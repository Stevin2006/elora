import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect } from "react";
import { Screen, T } from "@/components/ui";
import { useMe } from "@/lib/data";
import { syncCall } from "@/lib/call";
/** Where a call notification lands. The ringing screen takes over if the call is still open. */
export default function OpenCall() {
  const { id } = useLocalSearchParams<{ id: string }>(), router = useRouter(), me = useMe().data?.id;
  useEffect(() => { if (me) void syncCall(id, me).finally(() => router.replace("/calls")); }, [id, me, router]);
  return <Screen><T color="muted">Opening your call</T></Screen>;
}
