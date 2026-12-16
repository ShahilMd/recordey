import { detectCaptureSupport } from '../capture.support.ts';

export interface CameraDevice {
  readonly deviceId: string;
  readonly label: string;
}

export interface CameraDeviceSnapshot {
  readonly devices: readonly CameraDevice[];
  readonly selectedDeviceId: string | null;
  readonly supported: boolean;
}

export type CameraDeviceListener = (snapshot: CameraDeviceSnapshot) => void;

const IDLE_SNAPSHOT: CameraDeviceSnapshot = {
  devices: [],
  selectedDeviceId: null,
  supported: false,
};

/**
 * Owns camera inventory, not camera sessions. Capture managers stay focused
 * on streams; this manager answers "which cameras exist right now?".
 */
export class CameraDeviceManager {
  private devices: CameraDevice[] = [];
  private selectedDeviceId: string | null = null;
  private supported = detectCaptureSupport().deviceEnumeration;
  private refreshId = 0;
  private refreshScheduled = false;
  private attachedMediaDevices: MediaDevices | null = null;
  private listeners = new Set<CameraDeviceListener>();
  private snapshot: CameraDeviceSnapshot = {
    devices: [],
    selectedDeviceId: null,
    supported: this.supported,
  };

  subscribe = (listener: CameraDeviceListener): (() => void) => {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): CameraDeviceSnapshot => this.snapshot;

  select = (deviceId: string | null): void => {
    if (this.selectedDeviceId === deviceId) {
      return;
    }

    this.selectedDeviceId = deviceId;
    this.commit();
  };

  async refresh(): Promise<void> {
    const mediaDevices = globalThis.navigator?.mediaDevices;

    if (!mediaDevices || typeof mediaDevices.enumerateDevices !== 'function') {
      this.supported = false;
      this.devices = [];
      this.selectedDeviceId = null;
      this.commit();
      return;
    }

    this.attachDeviceChangeListener(mediaDevices);

    const refreshId = ++this.refreshId;

    let deviceInfos: MediaDeviceInfo[];

    try {
      deviceInfos = await mediaDevices.enumerateDevices();
    } catch {
      if (refreshId === this.refreshId) {
        this.supported = false;
        this.devices = [];
        // The inventory is gone, so the old selection cannot be trusted.
        // Otherwise the next capture would send it as an `exact` constraint.
        this.selectedDeviceId = null;
        this.commit();
      }
      return;
    }

    // A newer refresh started while this one was waiting: discard the result.
    if (refreshId !== this.refreshId) {
      return;
    }

    const seen = new Set<string>();
    const devices: CameraDevice[] = [];

    deviceInfos.forEach((info) => {
      if (info.kind !== 'videoinput' || !info.deviceId || seen.has(info.deviceId)) {
        return;
      }

      seen.add(info.deviceId);
      devices.push({
        deviceId: info.deviceId,
        // Labels stay blank until camera permission is granted.
        label: info.label || `Camera ${devices.length + 1}`,
      });
    });

    this.supported = true;
    this.devices = devices;

    if (
      this.selectedDeviceId &&
      !devices.some((device) => device.deviceId === this.selectedDeviceId)
    ) {
      this.selectedDeviceId = null;
    }

    this.commit();
  }

  dispose(): void {
    this.refreshId += 1;

    if (this.attachedMediaDevices) {
      this.attachedMediaDevices.removeEventListener('devicechange', this.handleDeviceChange);
      this.attachedMediaDevices = null;
    }

    this.listeners.clear();
    this.devices = [];
    this.selectedDeviceId = null;
    this.snapshot = IDLE_SNAPSHOT;
  }

  private handleDeviceChange = (): void => {
    // Plugging in a hub can fire several events in a burst; one deferred
    // refresh is enough and `refreshId` still guards against overlap.
    if (this.refreshScheduled) {
      return;
    }

    this.refreshScheduled = true;

    queueMicrotask(() => {
      this.refreshScheduled = false;

      // The owner unmounted between the event and this microtask.
      if (!this.attachedMediaDevices) {
        return;
      }

      void this.refresh();
    });
  };

  private attachDeviceChangeListener(mediaDevices: MediaDevices): void {
    if (this.attachedMediaDevices === mediaDevices) {
      return;
    }

    if (this.attachedMediaDevices) {
      this.attachedMediaDevices.removeEventListener('devicechange', this.handleDeviceChange);
    }

    mediaDevices.addEventListener('devicechange', this.handleDeviceChange);
    this.attachedMediaDevices = mediaDevices;
  }

  private commit(): void {
    this.snapshot = {
      devices: this.devices,
      selectedDeviceId: this.selectedDeviceId,
      supported: this.supported,
    };

    for (const listener of this.listeners) {
      listener(this.snapshot);
    }
  }
}
