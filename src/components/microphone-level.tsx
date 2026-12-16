import { useEffect, useRef, useState } from 'react';
import { Button } from './motion/button/base';

export function MicrophoneLevel({ stream }: { stream: MediaStream }) {
  const [testing, setTesting] = useState(false);
  const [level, setLevel] = useState(0);
  const [error, setError] = useState(false);
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => () => cleanupRef.current?.(), [stream]);

  const toggleTest = async () => {
    if (cleanupRef.current) {
      cleanupRef.current();
      setTesting(false);
      setLevel(0);
      return;
    }

    let context: AudioContext | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;
    const cleanup = () => {
      clearInterval(timer);
      if (context && context.state !== 'closed') void context.close().catch(() => {});
      cleanupRef.current = null;
    };

    setError(false);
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
        setLevel(Math.min(1, Math.sqrt(sum / samples.length) * 4));
      }, 80);
    } catch {
      if (cleanupRef.current !== cleanup) return;
      cleanup();
      setTesting(false);
      setError(true);
    }
  };

  return (
    <div className="mic-test">
      <div className="mic-test-bar">
        <Button variant="ghost" className="studio-button" onClick={toggleTest}>
          {testing ? 'Stop test' : 'Test microphone'}
        </Button>
        {testing && <meter min={0} max={1} value={level} aria-label="Microphone input level" />}
      </div>
      {testing && <p className="input-note">Speak to check the input level.</p>}
      {error && <p role="alert">Microphone testing is unavailable in this browser.</p>}
    </div>
  );
}
