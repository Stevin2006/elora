"use client";
import { Mic, RotateCcw, Square } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useRecorder } from "@/lib/audio";
import { duration } from "@/lib/format";
import { Button, Notice } from "./ui";
/** Record, listen back, redo. Nothing leaves the device until the page around it saves. */
export function Recorder({ value, onChange, max = 1800, disabled }: { value: Blob | null; onChange: (b: Blob | null) => void; max?: number; disabled?: boolean }) {
  const r = useRecorder(max), [levels, setLevels] = useState<number[]>([]), url = useMemo(() => (value ? URL.createObjectURL(value) : null), [value]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  const [seen, setSeen] = useState(0);
  if (r.state === "recording" && r.seconds !== seen) { setSeen(r.seconds); setLevels((l) => [...l.slice(-47), r.level]); }
  const stop = async () => onChange(await r.stop());
  return (
    <div className="grid gap-3">{r.problem && <Notice tone="error">{r.problem}</Notice>}
      {value && url ? <div className="flex items-center gap-2"><audio src={url} controls className="min-w-0 flex-1" /><Button size="sm" tone="soft" icon={RotateCcw} disabled={disabled} onClick={() => onChange(null)}>Redo</Button></div>
        : r.state === "recording" ? <div className="flex items-center gap-4 rounded-card bg-tint px-5 py-4 text-on-tint"><span role="timer" className="w-14 text-lg font-semibold tabular-nums">{duration(r.seconds)}</span><span aria-hidden className="flex h-10 flex-1 items-center justify-end gap-[3px] overflow-hidden">{levels.map((l, i) => <span key={i} className="w-1 shrink-0 rounded-full bg-primary" style={{ height: `${10 + l * 90}%` }} />)}</span><Button icon={Square} onClick={stop}>Stop</Button></div>
        : <Button icon={Mic} tone="soft" disabled={disabled} className="min-h-14" onClick={() => { setLevels([]); void r.start(); }}>Record</Button>}</div>
  );
}
