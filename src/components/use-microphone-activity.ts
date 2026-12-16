import { useEffect, useRef } from 'react';

export function useMicrophoneActivity(stream: MediaStream | null) {
  const contextRef = useRef<AudioContext | null>(null);
  const wavesRef = useRef<SVGGElement>(null);

  const stop = () => {
    const context = contextRef.current;
    contextRef.current = null;
    if (context && context.state !== 'closed') void context.close().catch(() => {});
  };

  // Start Web Audio during the mic click, before the permission prompt.
  const prepare = () => {
    stop();
    try {
      const context = new AudioContext();
      contextRef.current = context;
      void context.resume().catch(() => {});
      return () => {
        if (contextRef.current === context) stop();
      };
    } catch {
      // Capture can still work in browsers without a usable analyser.
      return undefined;
    }
  };

  useEffect(() => () => {
    const context = contextRef.current;
    contextRef.current = null;
    if (context && context.state !== 'closed') void context.close().catch(() => {});
  }, []);

  useEffect(() => {
    const context = contextRef.current;
    const waves = wavesRef.current;
    if (!stream || !context || !waves || context.state === 'closed') return;

    let analyser: AnalyserNode;
    let source: MediaStreamAudioSourceNode;
    try {
      analyser = context.createAnalyser();
      source = context.createMediaStreamSource(stream);
    } catch {
      contextRef.current = null;
      void context.close().catch(() => {});
      return;
    }
    source.connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    const update = () => {
      analyser.getFloatTimeDomainData(samples);
      const power = samples.reduce((sum, sample) => sum + sample * sample, 0);
      const level = Math.sqrt(power / samples.length);
      waves.dataset.level = level >= 0.06 ? '2' : level >= 0.012 ? '1' : '0';
    };
    const timer = window.setInterval(update, 80);

    return () => {
      clearInterval(timer);
      source.disconnect();
      delete waves.dataset.level;
      if (contextRef.current === context) {
        contextRef.current = null;
        if (context.state !== 'closed') void context.close().catch(() => {});
      }
    };
  }, [stream]);

  return { prepare, stop, wavesRef };
}
