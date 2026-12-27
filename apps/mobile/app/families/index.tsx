import { useRouter } from "expo-router";
import { ChevronRight, Plus } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";
import { FamilyRequests } from "@/components/family-requests";
import { go } from "@/components/parts";
import { FamilyForm } from "@/components/relatives";
import { Badge, Button, Card, Empty, IconBtn, Loaded, Row, Screen, T, useC } from "@/components/ui";
import { useFamilies } from "@/lib/data";
export default function Families() {
  const q = useFamilies(), router = useRouter(), c = useC(), [open, setOpen] = useState(false);
  return <Screen back title="Families" onRefresh={q.refetch} intro="You can belong to several families, like your mother's side and your father's. Each keeps its own posts and chat." actions={<IconBtn label="New family" icon={Plus} onPress={() => setOpen(true)} />}>
    <FamilyRequests />
    <Loaded query={q}>{(l) => l.length ? <View style={{ gap: 12 }}>{l.map((f) => <Card key={f.id} onPress={() => router.push(go(`/families/${f.id}`))}><Row><View style={{ flex: 1, gap: 3 }}><T size={19} weight={600}>{f.name}</T>{!!f.description && <T color="muted" lines={2}>{f.description}</T>}<T size={15} color="muted">{f.member_count} {f.member_count === 1 ? "person" : "people"}</T></View>{f.role === "ADMIN" && <Badge>Admin</Badge>}<ChevronRight size={20} color={c.muted} /></Row></Card>)}</View> : <Empty title="Start with one family" action={<Button title="Create a family" onPress={() => setOpen(true)} />}>Create one and invite people, or open an invitation link someone sent you.</Empty>}</Loaded>
    <Button tone="soft" title="I have an invitation" onPress={() => router.push("/join")} />{open && <FamilyForm onClose={() => setOpen(false)} onDone={(f) => router.push(go(`/families/${f.id}`))} />}</Screen>;
}
