"use client";
import type { Family, Gender } from "@elora/shared-types";
import { usernameProblem } from "@elora/validation";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { UsernameField } from "@/components/friends";
import { LanguageForm } from "@/components/languages";
import { PhotoPicker } from "@/components/photo-picker";
import { Button, Field, Input, Select, Skeleton, Textarea } from "@/components/ui";
import { api, ok, useAct, useMe } from "@/lib/data";
const GENDERS: [Gender, string][] = [["UNSPECIFIED", "Prefer not to say"], ["FEMALE", "Female"], ["MALE", "Male"], ["OTHER", "Another"]];
export default function Onboarding() {
  const router = useRouter(), me = useMe(), qc = useQueryClient();
  const [step, setStep] = useState<"profile" | "languages" | "family">("profile");
  const [gender, setGender] = useState<Gender>("UNSPECIFIED"), [bio, setBio] = useState(""), [picked, setPicked] = useState<string | null>(null), [photo, setPhoto] = useState<string | null>(null);
  const [family, setFamily] = useState(""), [link, setLink] = useState("");
  const invited = typeof window !== "undefined" && !!sessionStorage.getItem("elora-invite");
  useEffect(() => { if ((me.error as { status?: number } | null)?.status === 401) router.replace("/welcome"); }, [me.error, router]);
  const save = useAct((onboarded: boolean) => ok(api.PATCH("/api/v1/users/me", { body: { gender, bio, onboarded, ...(picked ? { username: picked } : {}), ...(photo ? { avatar_media_id: photo } : {}) } })), // The app sends anyone who hasn't finished here back to this page, so it must see the new profile at once.
    { onDone: (m) => qc.setQueryData(["me"], m) });
  const create = useAct(async (): Promise<Family> => { const f = await ok(api.POST("/api/v1/families", { body: { name: family.trim(), description: "", chat_history_policy: "FROM_JOIN" } })); await save.mutateAsync(true); return f; },
    { refresh: [["families"], ["tree"]], onDone: (f) => router.replace(`/families/${f.id}`) });
  if (!me.data) return <div className="grid gap-4"><Skeleton className="h-10" /><Skeleton className="h-40" /></div>;
  if (step === "profile") return (
    <div className="grid gap-5">
      <h1 className="text-[2.2rem]">Hello, {me.data.display_name.split(" ")[0]}</h1><p className="text-muted">Help your family recognise you. You can change all of this later.</p>
      <PhotoPicker me={me.data} onPicked={setPhoto} />
      <UsernameField value={picked ?? me.data.username} onChange={setPicked} />
      <Field label="Gender" hint="Used only to name relationships, like aunt or uncle.">{(p) => <Select {...p} value={gender} onChange={(e) => setGender(e.target.value as Gender)}>{GENDERS.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</Select>}</Field>
      <Field label="About you">{(p) => <Textarea {...p} value={bio} onChange={(e) => setBio(e.target.value)} maxLength={300} placeholder="Where you live, what you're up to" />}</Field>
      <Button busy={save.isPending} disabled={!!usernameProblem(picked ?? me.data.username)} onClick={async () => { await save.mutateAsync(false); setStep("languages"); }}>Continue</Button>
    </div>
  );
  if (step === "languages") return (
    <div className="grid gap-5">
      <h1 className="text-[2.2rem]">Your languages</h1><p className="text-muted">Everyone in a family can use a different one.</p>
      <LanguageForm action="Continue" onSaved={async () => { if (invited) { await save.mutateAsync(true); router.replace("/join"); } else setStep("family"); }} />
    </div>
  );
  return (
    <div className="grid gap-5">
      <h1 className="text-[2.2rem]">Start your family</h1><p className="text-muted">Give your family a name. You'll be able to build the tree and invite everyone next.</p>
      <Field label="Family name">{(p) => <Input {...p} value={family} onChange={(e) => setFamily(e.target.value)} placeholder="The Pillai family" maxLength={80} autoFocus />}</Field>
      <Button busy={create.isPending} disabled={!family.trim()} onClick={() => create.mutate()}>Create family</Button>
      <div className="flex items-center gap-3 text-muted"><span className="h-px flex-1 bg-line" />or<span className="h-px flex-1 bg-line" /></div>
      <Field label="Paste an invitation link">{(p) => <Input {...p} value={link} onChange={(e) => setLink(e.target.value)} />}</Field>
      <Button tone="soft" disabled={!link.includes("#")} onClick={async () => { sessionStorage.setItem("elora-invite", link.split("#").pop()!.trim()); await save.mutateAsync(true); router.replace("/join"); }}>Join a family</Button>
      <Button tone="quiet" onClick={async () => { await save.mutateAsync(true); router.replace("/"); }}>I'll do this later</Button>
    </div>
  );
}
