"use client";
import { useState } from "react";
import { api, ok, useAct } from "@/lib/data";
import { Button, Dialog, Field, Textarea } from "./ui";
export interface Target { target_type: "USER" | "POST" | "COMMENT" | "MESSAGE" | "STORY"; target_id: string }
export function ReportDialog({ target, onClose }: { target: Target | null; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const send = useAct(() => ok(api.POST("/api/v1/reports", { body: { ...target!, reason } })), { done: "Report sent", onDone: () => { setReason(""); onClose(); } });
  return <Dialog open={!!target} onClose={onClose} title="Report this" description="Your report is private. The person isn't told."><div className="grid gap-4"><Field label="What's wrong?">{(p) => <Textarea {...p} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />}</Field><Button busy={send.isPending} disabled={reason.trim().length < 3} onClick={() => send.mutate()}>Send report</Button></div></Dialog>;
}
