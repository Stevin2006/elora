"use client";
import type { Gender, PersonCard } from "@elora/shared-types";
import { useState } from "react";
import { api, ok, useAct } from "@/lib/data";
import { sentence } from "@/lib/format";
import { Button, Dialog, Field, Input, Select } from "./ui";
/** Name and gender of someone without an account. The gender decides whether they're an aunt or an uncle. */
export function EditPerson({ family, person, onClose }: { family: string; person: PersonCard; onClose: () => void }) {
  const [name, setName] = useState(person.name), [gender, setGender] = useState(person.gender as Gender);
  const save = useAct(() => ok(api.PATCH("/api/v1/families/{family_id}/people/{person_id}", { params: { path: { family_id: family, person_id: person.id } }, body: { name: name.trim(), gender } })), { refresh: [["family"], ["tree"], ["person"]], done: "Saved", onDone: onClose });
  return <Dialog open onClose={onClose} title={`Edit ${person.name}`}><form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
    <Field label="Name">{(x) => <Input {...x} required value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />}</Field>
    <Field label="Gender" hint="Used to name how you're related, like aunt or uncle.">{(x) => <Select {...x} value={gender} onChange={(e) => setGender(e.target.value as Gender)}>{(["FEMALE", "MALE", "OTHER", "UNSPECIFIED"] as const).map((g) => <option key={g} value={g}>{g === "UNSPECIFIED" ? "Not sure" : sentence(g)}</option>)}</Select>}</Field>
    <Button type="submit" busy={save.isPending} disabled={!name.trim()}>Save</Button></form></Dialog>;
}
