"use client";
import type { Family } from "@elora/shared-types";
import { useState } from "react";
import { api, ok, useAct } from "@/lib/data";
import { Button, Dialog, Field, Input, Textarea, Toggle } from "./ui";
export function FamilyForm({ open, onClose, family, onDone }: { open: boolean; onClose: () => void; family?: Family; onDone?: (f: Family) => void }) {
  const [name, setName] = useState(family?.name ?? ""), [description, setD] = useState(family?.description ?? ""), [full, setFull] = useState(family?.chat_history_policy === "FULL");
  const save = useAct(() => { const body = { name: name.trim(), description, chat_history_policy: full ? "FULL" as const : "FROM_JOIN" as const }; return ok(family ? api.PATCH("/api/v1/families/{family_id}", { params: { path: { family_id: family.id } }, body }) : api.POST("/api/v1/families", { body })); }, { refresh: [["families"], ["tree"], ["conversations"]], onDone: (f) => { onClose(); onDone?.(f); } });
  return <Dialog open={open} onClose={onClose} title={family ? "Edit family" : "Create a family"}><form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}><Field label="Family name">{(p) => <Input {...p} required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />}</Field><Field label="About this family">{(p) => <Textarea {...p} maxLength={300} rows={2} value={description} onChange={(e) => setD(e.target.value)} />}</Field><Toggle label="New members see older messages" hint="Off means the family chat starts for them on the day they join." checked={full} onChange={setFull} /><Button type="submit" busy={save.isPending} disabled={!name.trim()}>{family ? "Save" : "Create family"}</Button></form></Dialog>;
}
