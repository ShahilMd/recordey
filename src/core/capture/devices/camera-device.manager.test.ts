import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import {
  deferred,
  fakeMediaDevice,
  installMediaDevices,
  restoreNavigator,
} from '../capture.test-utils.ts';
import { CameraDeviceManager } from './camera-device.manager.ts';

afterEach(restoreNavigator);

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

test('refresh keeps video inputs, dedupes them and labels unnamed cameras', async () => {
  installMediaDevices({
    enumerateDevices: async () => [
      fakeMediaDevice('cam-1', ''),
      fakeMediaDevice('cam-1', ''),
      fakeMediaDevice('cam-2', 'Front'),
      fakeMediaDevice('mic-1', 'Mic', 'audioinput'),
      fakeMediaDevice('', 'Broken'),
    ],
  });

  const manager = new CameraDeviceManager();
  await manager.refresh();

  assert.equal(manager.getSnapshot().supported, true);
  assert.deepEqual(manager.getSnapshot().devices, [
    { deviceId: 'cam-1', label: 'Camera 1' },
    { deviceId: 'cam-2', label: 'Front' },
  ]);
});

test('a stale enumeration result never replaces a newer one', async () => {
  const first = deferred<MediaDeviceInfo[]>();
  const second = deferred<MediaDeviceInfo[]>();
  let call = 0;

  installMediaDevices({
    enumerateDevices: () => (++call === 1 ? first.promise : second.promise),
  });

  const manager = new CameraDeviceManager();
  const refreshA = manager.refresh();
  const refreshB = manager.refresh();

  second.resolve([fakeMediaDevice('cam-2', 'Front')]);
  await refreshB;

  assert.deepEqual(manager.getSnapshot().devices, [
    { deviceId: 'cam-2', label: 'Front' },
  ]);

  first.resolve([fakeMediaDevice('cam-1', 'Back')]);
  await refreshA;

  assert.deepEqual(
    manager.getSnapshot().devices,
    [{ deviceId: 'cam-2', label: 'Front' }],
    'the older result is discarded',
  );
});

test('a selected camera that disappears falls back to the default', async () => {
  let deviceInfos = [fakeMediaDevice('cam-1', 'Back')];

  installMediaDevices({ enumerateDevices: async () => deviceInfos });

  const manager = new CameraDeviceManager();
  await manager.refresh();
  manager.select('cam-1');

  assert.equal(manager.getSnapshot().selectedDeviceId, 'cam-1');

  deviceInfos = [fakeMediaDevice('cam-2', 'Front')];
  await manager.refresh();

  assert.equal(manager.getSnapshot().selectedDeviceId, null);
});

test('a failure to enumerate reports an unsupported inventory', async () => {
  installMediaDevices({
    enumerateDevices: async () => {
      throw new DOMException('denied', 'NotAllowedError');
    },
  });

  const manager = new CameraDeviceManager();
  await manager.refresh();

  assert.equal(manager.getSnapshot().supported, false);
  assert.deepEqual(manager.getSnapshot().devices, []);
});

test('without enumerateDevices the inventory stays empty', async () => {
  installMediaDevices({});

  const manager = new CameraDeviceManager();
  await manager.refresh();

  assert.equal(manager.getSnapshot().supported, false);
  assert.deepEqual(manager.getSnapshot().devices, []);
});

test('devicechange coalesces into a single refresh', async () => {
  let calls = 0;
  const mediaDevices = installMediaDevices({
    enumerateDevices: async () => {
      calls += 1;
      return [fakeMediaDevice(`cam-${calls}`, `Camera ${calls}`)];
    },
  });

  const manager = new CameraDeviceManager();
  await manager.refresh();
  assert.equal(calls, 1);

  mediaDevices.dispatchEvent(new Event('devicechange'));
  mediaDevices.dispatchEvent(new Event('devicechange'));
  mediaDevices.dispatchEvent(new Event('devicechange'));

  await tick();

  assert.equal(calls, 2, 'the burst produced one enumeration');
  assert.equal(manager.getSnapshot().devices[0]?.deviceId, 'cam-2');
});

test('dispose detaches the devicechange listener', async () => {
  let calls = 0;
  const mediaDevices = installMediaDevices({
    enumerateDevices: async () => {
      calls += 1;
      return [fakeMediaDevice('cam-1', 'Back')];
    },
  });

  const manager = new CameraDeviceManager();
  await manager.refresh();
  manager.dispose();

  mediaDevices.dispatchEvent(new Event('devicechange'));
  await tick();

  assert.equal(calls, 1, 'no enumeration after dispose');
});

test('select stays bound when passed as a React callback', async () => {
  installMediaDevices({
    enumerateDevices: async () => [fakeMediaDevice('cam-1', 'Back')],
  });

  const manager = new CameraDeviceManager();
  await manager.refresh();

  const select = manager.select;
  select('cam-1');

  assert.equal(manager.getSnapshot().selectedDeviceId, 'cam-1');
});

test('a failed refresh clears the selection so the picker returns to the browser default', async () => {
  let shouldFail = false;

  installMediaDevices({
    enumerateDevices: async () => {
      if (shouldFail) {
        throw new DOMException('denied', 'NotAllowedError');
      }

      return [fakeMediaDevice('cam-1', 'Back')];
    },
  });

  const manager = new CameraDeviceManager();
  await manager.refresh();
  manager.select('cam-1');

  assert.equal(manager.getSnapshot().selectedDeviceId, 'cam-1');

  shouldFail = true;
  await manager.refresh();

  const snapshot = manager.getSnapshot();
  assert.equal(snapshot.supported, false);
  assert.deepEqual(snapshot.devices, []);
  assert.equal(snapshot.selectedDeviceId, null, 'no stale exact deviceId survives');
});
