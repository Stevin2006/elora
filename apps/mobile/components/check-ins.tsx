import { since } from "@elora/core";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { api, ok, useAct } from "@/lib/data";
import { go } from "./parts";
import { Button, Card, Row, T } from "./ui";
const KIND: Record<string, string> = { HURTFUL_WORDS: "Some words may have hurt", FRUSTRATION: "Someone sounded frustrated", MISUNDERSTANDING: "It may have been a misunderstanding" };
export const useSignals = () => useQuery({ queryKey: ["mediation", "signals"], queryFn: () => ok(api.GET("/api/v1/mediation/signals")) });
/** What April noticed by herself after a chat went quiet. Private to this person, and easy to wave away. */
export function CheckIns({ person }: { person?: string }) {
  const router = useRouter(), list = useSignals().data?.filter((s) => !person || s.person_id === person), dismiss = useAct((signal_id: string) => ok(api.POST("/api/v1/mediation/signals/{signal_id}/dismiss", { params: { path: { signal_id } } })), { refresh: [["mediation", "signals"], ["notifications"]] });
  return <>{list?.map((s) => <Card key={s.id} tone="tint"><T color="onTint"><T weight={700} color="onTint">{KIND[s.kind] ?? "Something felt tense"}{person ? "" : ` between you and ${s.person_name}`}.</T> Noticed {since(s.created_at)}. Only you see this, and April may be wrong.</T><Row><Button small title="Talk it through" onPress={() => router.push(go(`/reconnect?signal=${s.id}`))} /><Button small tone="quiet" title="It's fine" onPress={() => dismiss.mutate(s.id)} /></Row></Card>)}</>;
}
