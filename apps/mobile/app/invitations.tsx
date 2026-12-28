import { useRouter } from "expo-router";
import { FamilyRequests, useRequests } from "@/components/family-requests";
import { Button, Screen } from "@/components/ui";
/** Requests to join a family, and the way in for someone who was sent a link. */
export default function Invitations() {
  const router = useRouter(), q = useRequests();
  return <Screen back title="Invitations" onRefresh={q.refetch} intro="Requests to join a family show here. If you were sent a link, open it below."><FamilyRequests /><Button tone="soft" title="I have an invitation" onPress={() => router.push("/join")} /></Screen>;
}
