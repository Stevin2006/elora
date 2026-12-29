"use client";
import { alsoParentOf, childrenOfOne } from "@elora/core";
import type { Gender, Relation } from "@elora/shared-types";
import { useState } from "react";
import { toast } from "sonner";
import { api, ok, useAct, useFamilies, useTree } from "@/lib/data";
import { sentence } from "@/lib/format";
import { Button, Dialog, Field, Input, Notice, Select, Toggle } from "./ui";
const CLOSE: [Relation, string][] = [["PARENT", "parent"], ["CHILD", "child"], ["SPOUSE", "spouse"], ["SIBLING", "brother or sister"], ["HALF_SIBLING", "half-brother or half-sister"], ["ADOPTIVE_PARENT", "adoptive parent"], ["ADOPTED_CHILD", "adopted child"], ["STEP_PARENT", "step-parent"], ["STEP_CHILD", "step-child"], ["GUARDIAN", "guardian"], ["WARD", "ward"]];
/** Wider relations need the relative in between, because the tree stores only direct ties. */
const WIDE: [Relation, string, string][] = [["GRANDPARENT", "grandparent", "their child"], ["GRANDCHILD", "grandchild", "their parent"], ["AUNT_UNCLE", "aunt or uncle", "their brother or sister"], ["NIECE_NEPHEW", "niece or nephew", "their parent"], ["COUSIN", "cousin", "their parent"], ["PARENT_IN_LAW", "parent-in-law", "their child"], ["CHILD_IN_LAW", "son or daughter-in-law", "their spouse"], ["SIBLING_IN_LAW", "brother or sister-in-law", "the person who links them"]];
export function AddRelative({ open, onClose, familyId, anchor }: { open: boolean; onClose: () => void; familyId?: string; anchor?: string }) {
  const families = useFamilies().data ?? [], [fam, setFam] = useState(familyId ?? ""), family = fam || familyId || families[0]?.id;
  const tree = useTree(family).data, all = useTree().data, people = tree?.nodes ?? [];
  const [who, setWho] = useState(""), [relation, setRel] = useState<Relation>("PARENT"), [via, setVia] = useState(""), [existing, setExisting] = useState(""), [secret, setSecret] = useState(false), [also, setAlso] = useState(true);
  const [p, setP] = useState({ name: "", gender: "UNSPECIFIED" as Gender, birth_date: "", is_deceased: false });
  const from = who || (anchor ? people.find((n) => n.id === anchor)?.id ?? "" : tree?.root_person_id ?? people[0]?.id ?? ""), wide = WIDE.find(([r]) => r === relation), kids = relation === "SPOUSE" && !secret ? childrenOfOne(tree, from) : [];
  const add = useAct(() => ok(api.POST("/api/v1/relationships", { body: { family_id: family!, anchor_person_id: from, relation, via_person_id: wide && via ? via : null, person_id: existing || null, new_person: existing ? null : { name: p.name.trim(), gender: p.gender, birth_date: p.birth_date || null, is_deceased: p.is_deceased }, is_private: secret, also_parent: also && kids.length > 0 } })),
    { refresh: [["tree"], ["family"], ["families"], ["person"]], onDone: (r) => { toast.success(r.asked ? "Request sent" : "Added to the tree"); setP({ name: "", gender: "UNSPECIFIED", birth_date: "", is_deceased: false }); setExisting(""); setVia(""); onClose(); } });
  const name = people.find((n) => n.id === from)?.name, label = from === tree?.root_person_id ? "my" : `${name}'s`;
  const inside = new Set(people.map((n) => n.id));
  // Someone from another family has to agree first, and only a person with an account can.
  const known = (all?.nodes ?? []).filter((n) => n.id !== from && (inside.has(n.id) || n.claimed)), asking = known.find((n) => n.id === existing && !inside.has(n.id));
  return (
    <Dialog open={open} onClose={onClose} title="Add a relative">
      {!families.length ? <Notice>Create a family first, then build its tree.</Notice> : <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
        {!familyId && families.length > 1 && <Field label="Family">{(x) => <Select {...x} value={family} onChange={(e) => { setFam(e.target.value); setWho(""); setExisting(""); setVia(""); }}>{families.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</Select>}</Field>}
        <div className="grid items-start gap-4 sm:grid-cols-2"><Field label="They are" hint={tree && !from ? "Choose a family containing this person or select another relative." : undefined}>{(x) => <Select {...x} value={from} onChange={(e) => { setWho(e.target.value); setExisting(""); setVia(""); }}>{!from && <option value="">Choose a relative</option>}{people.map((n) => <option key={n.id} value={n.id}>{n.id === tree?.root_person_id ? "My" : `${n.name}'s`}</option>)}</Select>}</Field>
          <Field label="Relationship" hint={["PARENT", "CHILD", "SIBLING"].includes(relation) ? "Parents, brothers and sisters are linked with them. You can remove a link that isn't right." : undefined}>{(x) => <Select {...x} value={relation} onChange={(e) => { setRel(e.target.value as Relation); setVia(""); }}>{[...CLOSE, ...WIDE].map(([v, n]) => <option key={v} value={v}>{n}</option>)}</Select>}</Field></div>
        {wide && <Field label={`Through whom? (${wide[2]})`} hint="The tree works out wider relationships from close ones.">{(x) => <Select {...x} required value={via} onChange={(e) => setVia(e.target.value)}><option value="">Choose a relative</option>{people.filter((n) => n.id !== from).map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}</Select>}</Field>}
        <Field label="Who is it?" hint={asking && "They're in another of your families. They join this one once they accept."}>{(x) => <Select {...x} value={existing} onChange={(e) => setExisting(e.target.value)}><option value="">Someone new</option>{known.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}</Select>}</Field>
        {!existing && <><Field label="Name">{(x) => <Input {...x} required value={p.name} maxLength={80} onChange={(e) => setP({ ...p, name: e.target.value })} />}</Field>
          <div className="grid gap-4 sm:grid-cols-2"><Field label="Gender">{(x) => <Select {...x} value={p.gender} onChange={(e) => setP({ ...p, gender: e.target.value as Gender })}>{(["FEMALE", "MALE", "OTHER", "UNSPECIFIED"] as const).map((g) => <option key={g} value={g}>{g === "UNSPECIFIED" ? "Not sure" : sentence(g)}</option>)}</Select>}</Field><Field label="Date of birth">{(x) => <Input {...x} type="date" value={p.birth_date} onChange={(e) => setP({ ...p, birth_date: e.target.value })} />}</Field></div>
          <Toggle label="They have passed away" checked={p.is_deceased} onChange={(is_deceased) => setP({ ...p, is_deceased })} /></>}
        {kids.length > 0 && !asking && <Toggle label={alsoParentOf(kids)} hint="Turn this off if they aren't." checked={also} onChange={setAlso} />}
        <Toggle label="Keep this link private" hint="Only you and the two people it connects can see it." checked={secret} onChange={setSecret} />
        <Button type="submit" busy={add.isPending} disabled={!from || (!existing && !p.name.trim()) || (!!wide && !via)}>{asking ? `Ask ${asking.name} to join` : <>Add {label} {([...CLOSE, ...WIDE].find(([r]) => r === relation)![1])}</>}</Button></form>}
    </Dialog>
  );
}
