import { LANGUAGES, SPOKEN_LANGUAGES } from "@elora/core";
import type { Language, SpokenLanguage } from "@elora/shared-types";
import { birthDateProblem, identifierProblem, passwordProblem } from "@elora/validation";
import { useState } from "react";
import { CodeStep, type Sent } from "@/components/code";
import { Button, DateField, Field, Input, isoDate, Pick, Screen, T } from "@/components/ui";
import { failed } from "@/lib/data";
import { anonymous, signIn } from "@/lib/session";
export default function SignUp() {
  const [name, setName] = useState(""), [who, setWho] = useState(""), [born, setBorn] = useState<Date | null>(null), [language, setLang] = useState<Language>("en-IN"), [talk, setTalk] = useState<SpokenLanguage>("en-IN"), [password, setPw] = useState(""), [tried, setTried] = useState(false), [busy, setBusy] = useState(false), [sent, setSent] = useState<Sent | null>(null);
  const bad = { name: name.trim() ? null : "Enter the name your family knows you by", who: identifierProblem(who), born: birthDateProblem(born ? isoDate(born) : ""), password: passwordProblem(password) }, show = (k: keyof typeof bad) => (tried ? bad[k] : null);
  const go = async () => { setTried(true); if (Object.values(bad).some(Boolean)) return; setBusy(true); try { setSent(await anonymous<Sent>("/auth/register", { display_name: name.trim(), identifier: who, birth_date: isoDate(born!), preferred_language: language, communication_language: talk, password, time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone })); } catch (e) { failed(e); } finally { setBusy(false); } };
  if (sent) return <Screen back title="Enter your code"><CodeStep sent={sent} purpose="VERIFY" action="Create account" submit={(code) => signIn("verify", { identifier: sent.identifier, code })} /></Screen>;
  return <Screen back title="Create your account">
    <Field label="Your name" error={show("name")}><Input value={name} onChangeText={setName} autoComplete="name" maxLength={80} /></Field><Field label="Email or phone" error={show("who")}><Input value={who} onChangeText={setWho} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="username" /></Field>
    <DateField label="Date of birth" value={born} onChange={setBorn} max={new Date()} />{!!show("born") && <T size={15} color="error">{show("born")}</T>}
    <Field label="App language"><Pick label="App language" value={language} onChange={(v) => { setLang(v); setTalk(v); }} options={LANGUAGES} /></Field><Field label="Language for April and chats" hint="Messages in other languages can be translated into this one."><Pick label="Language for April and chats" value={talk} onChange={setTalk} options={SPOKEN_LANGUAGES} /></Field><Field label="Password" hint="At least 10 characters" error={show("password")}><Input value={password} onChangeText={setPw} secureTextEntry autoComplete="new-password" /></Field><Button title="Continue" busy={busy} onPress={go} /></Screen>;
}
