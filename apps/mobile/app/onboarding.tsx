import type { Gender } from "@elora/shared-types";
import { usernameProblem } from "@elora/validation";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { UsernameField } from "@/components/friends";
import { LanguageForm } from "@/components/languages";
import { PhotoPick } from "@/components/photo";
import { Button, Field, Input, Pick, Screen, T } from "@/components/ui";
import { api, ok, useAct, useMe } from "@/lib/data";
import { useInvite } from "@/lib/invite";
export const GENDERS: [Gender, string][] = [["UNSPECIFIED", "Prefer not to say"], ["FEMALE", "Female"], ["MALE", "Male"], ["OTHER", "Another"]];
export default function Onboarding() {
  const router = useRouter(), me = useMe().data, qc = useQueryClient(), token = useInvite((s) => s.token);
  const [step, setStep] = useState(0), [gender, setG] = useState<Gender>("UNSPECIFIED"), [bio, setBio] = useState(""), [picked, setPicked] = useState<string | null>(null), [photo, setPhoto] = useState<string | null>(null), [family, setF] = useState(""), [link, setLink] = useState("");
  const save = useAct((onboarded: boolean) => ok(api.PATCH("/api/v1/users/me", { body: { gender, bio, onboarded, ...(picked ? { username: picked } : {}), ...(photo ? { avatar_media_id: photo } : {}) } })), { onDone: (m) => qc.setQueryData(["me"], m) });
  const create = useAct(async () => { const f = await ok(api.POST("/api/v1/families", { body: { name: family.trim(), description: "", chat_history_policy: "FROM_JOIN" } })); await save.mutateAsync(true); return f; }, { refresh: [["families"], ["tree"]], onDone: (f) => { router.replace("/"); router.push(`/families/${f.id}`); } });
  if (!me) return <Screen><T color="muted">One moment</T></Screen>;
  if (!step) return <Screen title={`Hello, ${me.display_name.split(" ")[0]}`} intro="Help your family recognise you. You can change all of this later."><PhotoPick me={me} onPicked={setPhoto} /><UsernameField value={picked ?? me.username} onChange={setPicked} /><Field label="Gender" hint="Used only to name relationships, like aunt or uncle."><Pick label="Gender" value={gender} onChange={setG} options={GENDERS} /></Field><Field label="About you"><Input multiline value={bio} onChangeText={setBio} maxLength={300} placeholder="Where you live, what you're up to" /></Field>
    <Button title="Continue" busy={save.isPending} disabled={!!usernameProblem(picked ?? me.username)} onPress={async () => { try { await save.mutateAsync(false); setStep(1); } catch { /* already shown */ } }} /></Screen>;
  if (step === 1) return <Screen title="Your languages" intro="Everyone in a family can use a different one."><LanguageForm action="Continue" onSaved={async () => { if (!token) return setStep(2); try { await save.mutateAsync(true); router.replace("/join"); } catch { /* already shown */ } }} /></Screen>;
  return <Screen title="Start your family" intro="Give your family a name. You'll be able to build the tree and invite everyone next."><Field label="Family name"><Input value={family} onChangeText={setF} maxLength={80} placeholder="The Pillai family" /></Field><Button title="Create family" busy={create.isPending} disabled={!family.trim()} onPress={() => create.mutate(undefined)} />
    <Field label="Or paste an invitation link"><Input value={link} onChangeText={setLink} autoCapitalize="none" autoCorrect={false} /></Field><Button tone="soft" title="Join a family" disabled={!link.includes("#")} onPress={async () => { useInvite.setState({ token: link.split("#").pop()!.trim() }); try { await save.mutateAsync(true); router.replace("/join"); } catch { /* already shown */ } }} /><Button tone="quiet" title="I'll do this later" onPress={async () => { try { await save.mutateAsync(true); router.replace("/"); } catch { /* already shown */ } }} /></Screen>;
}
