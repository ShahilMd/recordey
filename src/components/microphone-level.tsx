import { useEffect, useRef, useState } from 'react';
import { Button } from './motion/button/base';

export function MicrophoneLevel({ stream, onError }: { stream: MediaStream; onError: (message: string) => void }) {
  const [testing, setTesting] = useState(false);
  const cleanupRef = useRef<(() => void) | null>(null);
  const meterRef = useRef<HTMLMeterElement>(null);

  useEffect(() => () => cleanupRef.current?.(), [stream]);

  useEffect(() => {
    if (testing && meterRef.current) meterRef.current.value = 0;
  }, [testing]);

  const toggleTest = async () => {
    if (cleanupRef.current) {
      cleanupRef.current();
      setTesting(false);
      return;
    }

    let context: AudioContext | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;
    const cleanup = () => {
      clearInterval(timer);
      if (context && context.state !== 'closed') void context.close().catch(() => {});
      cleanupRef.current = null;
    };

    cleanupRef.current = cleanup;
    setTesting(true);
    try {
      context = new AudioContext();
      const analyser = context.createAnalyser();
      const source = context.createMediaStreamSource(stream);
      source.connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      await context.resume();
      if (cleanupRef.current !== cleanup) return;

      timer = setInterval(() => {
        analyser.getFloatTimeDomainData(samples);
        const sum = samples.reduce((total, sample) => total + sample * sample, 0);
        // The meter is a live indicator, not UI state: writing the DOM value
        // avoids re-rendering the button and its motion wrapper 12 times a second.
        if (meterRef.current) {
          meterRef.current.value = Math.min(1, Math.sqrt(sum / samples.length) * 4);
        }
      }, 80);
    } catch {
      if (cleanupRef.current !== cleanup) return;
      cleanup();
      setTesting(false);
      onError('Microphone testing is unavailable in this browser.');
    }
  };

  return (
    <div className="mic-test">
      <div className="mic-test-bar">
        <Button variant="ghost" className="studio-button" onClick={toggleTest}>
          {testing ? 'Stop test' : 'Test microphone'}
        </Button>
        {testing && <meter ref={meterRef} min={0} max={1} aria-label="Microphone input level" />}
      </div>
      {testing && <p className="input-note">Speak to check the input level.</p>}
    </div>
  );
}
