import { useEffect, useRef, useState } from "react";

// Never persist or transmit the local playback position or attachment URL.
let activeVoice: HTMLAudioElement | null = null;
const speeds = [1, 1.5, 2] as const;

export function SupportVoicePlayer({url, ar}: {url:string; ar:boolean}) {
  const audio = useRef<HTMLAudioElement>(null);
  const [speed, setSpeed] = useState<(typeof speeds)[number]>(1);
  useEffect(() => {
    const element = audio.current;
    return () => {
      element?.pause();
      if (activeVoice === element) activeVoice = null;
    };
  }, [url]);
  function changeSpeed() {
    const next = speeds[(speeds.indexOf(speed) + 1) % speeds.length];
    if (audio.current) audio.current.playbackRate = next;
    setSpeed(next);
  }
  return <div className="flex flex-wrap items-center gap-2" data-testid="support-voice-player">
    <audio ref={audio} controls src={url} preload="metadata" className="max-w-full min-w-0 flex-1"
      aria-label={ar ? "رسالة صوتية" : "Voice message"}
      onPlay={event => {
        const element = event.currentTarget;
        if (activeVoice && activeVoice !== element) activeVoice.pause();
        activeVoice = element;
        element.playbackRate = speed;
      }}
      onPause={event => { if (activeVoice === event.currentTarget) activeVoice = null; }}
      onEnded={event => { if (activeVoice === event.currentTarget) activeVoice = null; }}/>
    <button type="button" data-testid="support-voice-speed" onClick={changeSpeed}
      aria-label={ar ? "سرعة التشغيل الحالية " + speed : "Playback speed " + speed}
      className="min-h-10 rounded-full border border-border px-3 text-xs font-semibold tabular-nums">{speed}×</button>
  </div>;
}
