"use client";
import { fileProblem } from "@elora/validation";
import { Camera } from "lucide-react";
import { useState } from "react";
import { api, failed } from "@/lib/data";
import { problem } from "@/lib/problem";
import { Avatar } from "./ui";
export function PhotoPicker({ me, onPicked }: { me: { id: string; display_name: string; avatar_url?: string | null }; onPicked: (mediaId: string) => void }) {
  const [preview, setPreview] = useState<string | null>(null), [busy, setBusy] = useState(false);
  return (
    <label className="flex w-fit cursor-pointer items-center gap-4 rounded-card pr-4 focus-within:outline-2 focus-within:outline-primary">
      <Avatar id={me.id} name={me.display_name} url={preview ?? me.avatar_url} size={84} />
      <span className="inline-flex items-center gap-2 font-semibold text-primary"><Camera className="size-5" aria-hidden />{busy ? "Uploading…" : "Choose a photo"}</span>
      <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={busy} onChange={async (e) => {
        const f = e.target.files?.[0]; if (!f) return;
        const p = fileProblem(f.type, f.size); if (p) return void problem(p);
        setBusy(true); setPreview(URL.createObjectURL(f));
        try { onPicked((await api.upload({ data: f, type: f.type, name: f.name })).id); } catch (x) { setPreview(null); failed(x); } finally { setBusy(false); }
      }} />
    </label>
  );
}
