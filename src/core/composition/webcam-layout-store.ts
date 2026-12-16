import { DEFAULT_WEBCAM_LAYOUT, type WebcamLayout } from './scene-renderer.ts';

export function createWebcamLayoutStore() {
  let layout = DEFAULT_WEBCAM_LAYOUT;
  const listeners = new Set<() => void>();

  return {
    getSnapshot: () => layout,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    setLayout(next: WebcamLayout) {
      layout = next;
      for (const listener of listeners) listener();
    },
  };
}

export type WebcamLayoutStore = ReturnType<typeof createWebcamLayoutStore>;
