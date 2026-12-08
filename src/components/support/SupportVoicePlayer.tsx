import { useEffect, useRef, useState } from "react";
import { SUPPORT_ATTACHMENT_MAX_BYTES } from "@/lib/supportAttachments";

// Never persist or transmit the local playback position or attachment URL.
let activeVoice: HTMLAudioElement | null = null;
const speeds = [1, 1.5, 2] as const;
const WAVEFORM_BUCKETS = 48;

export function SupportVoicePlayer({url, ar}: {url:string; ar:boolean}) {
  const audio = useRef<HTMLAudioElement>(null);
  const [speed, setSpeed] = useState<(typeof speeds)[number]>(1);
  const [waveform, setWaveform] = useState<number[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    let context: AudioContext | null = null;
    async function buildWaveform() {
      try {
        const response = await fetch(url);
        if (!response.ok) throw new Error("Voice preview unavailable");
        const declaredLength = Number(response.headers.get("content-length"));
        if (Number.isFinite(declaredLength) && declaredLength > SUPPORT_ATTACHMENT_MAX_BYTES) throw new Error("Voice preview exceeds attachment limit");
        const bytes = await response.arrayBuffer();
        if (cancelled) return;
        if (bytes.byteLength === 0 || bytes.byteLength > SUPPORT_ATTACHMENT_MAX_BYTES) throw new Error("Voice preview exceeds attachment limit");
        const AudioContextConstructor = window.AudioContext;
        if (!AudioContextConstructor) throw new Error("Audio decoding unavailable");
        context = new AudioContextConstructor();
        const decoded = await context.decodeAudioData(bytes);
        const samples = decoded.getChannelData(0);
        const peaks = Array.from({length: WAVEFORM_BUCKETS}, (_, index) => {
          const start = Math.floor(index * samples.length / WAVEFORM_BUCKETS);
          const end = Math.max(start + 1, Math.floor((index + 1) * samples.length / WAVEFORM_BUCKETS));
          let peak = 0;
          for (let cursor = start; cursor < Math.min(end, samples.length); cursor += 1) peak = Math.max(peak, Math.abs(samples[cursor]));
          return peak;
        });
        const maximum = Math.max(...peaks, 0.001);
        if (!cancelled) setWaveform(peaks.map(peak => Math.max(8, Math.round(peak / maximum * 100))));
      } catch {
        if (!cancelled) setWaveform(null);
      } finally {
        if (context && context.state !== "closed") await context.close().catch(() => undefined);
      }
    }
    setWaveform(null);
    void buildWaveform();
    return () => {
      cancelled = true;
      if (context && context.state !== "closed") void context.close().catch(() => undefined);
    };
  }, [url]);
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
    {waveform && <div data-testid="support-voice-waveform" role="img" aria-label={ar ? "شكل الموجة الصوتية" : "Audio waveform"} className="flex h-8 min-w-0 flex-1 items-center justify-center gap-px overflow-hidden" aria-hidden={false}>
      {waveform.map((height, index) => <span key={index} className="w-1 shrink-0 rounded-full bg-current opacity-60" style={{height: height + "%"}} />)}
    </div>}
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
