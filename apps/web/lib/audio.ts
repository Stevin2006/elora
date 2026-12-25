"use client";
import { useCallback, useEffect, useRef, useState } from "react";

let playing: HTMLAudioElement | null = null;
export function stopAudio() { playing?.pause(); playing = null; }
export async function playBlob(blob: Blob): Promise<void> {
  stopAudio();
  if (!blob.size) return;
  const url = URL.createObjectURL(blob), el = new Audio(url);
  playing = el;
  try {
    await el.play();
    await new Promise<void>((done) => { el.onended = el.onpause = el.onerror = () => done(); });
  } finally { URL.revokeObjectURL(url); }
}

const MIME = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"];
/** Records the microphone. `level` is 0 to 1, for a live meter. */
export function useRecorder(maxSeconds = 600) {
  const [state, setState] = useState<"idle" | "recording">("idle");
  const [seconds, setSeconds] = useState(0), [level, setLevel] = useState(0), [problem, setProblem] = useState<string | null>(null);
  const live = useRef<{ finish: (keep: boolean) => Promise<Blob | null> } | null>(null);
  const stop = useCallback((keep = true) => live.current?.finish(keep) ?? Promise.resolve(null), []);
  const start = useCallback(async () => {
    setProblem(null);
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch { setProblem("Elora can't use your microphone. Allow it in your browser's site settings and try again."); return false; }
    const type = MIME.find((t) => MediaRecorder.isTypeSupported(t))!;
    const rec = new MediaRecorder(stream, { mimeType: type }), parts: Blob[] = [];
    rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
    const ctx = new AudioContext(), meter = ctx.createAnalyser(), buf = new Uint8Array(256);
    ctx.createMediaStreamSource(stream).connect(meter);
    const began = Date.now();
    const timer = setInterval(() => {
      meter.getByteTimeDomainData(buf);
      setLevel(Math.min(1, buf.reduce((m, v) => Math.max(m, Math.abs(v - 128)), 0) / 70));
      const s = (Date.now() - began) / 1000;
      setSeconds(s);
      if (s >= maxSeconds && rec.state === "recording") rec.stop();
    }, 80);
    const ended = new Promise<void>((r) => { rec.onstop = () => { clearInterval(timer); stream.getTracks().forEach((t) => t.stop()); void ctx.close(); setState("idle"); setLevel(0); r(); }; });
    live.current = { finish: async (keep) => { if (rec.state !== "inactive") rec.stop(); await ended; live.current = null; return keep && parts.length ? new Blob(parts, { type: type.split(";")[0] }) : null; } };
    rec.start(250);
    setSeconds(0); setState("recording");
    return true;
  }, [maxSeconds]);
  useEffect(() => () => { void live.current?.finish(false); }, []);
  return { state, seconds, level, problem, start, stop };
}
