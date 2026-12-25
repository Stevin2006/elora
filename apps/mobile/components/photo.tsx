import type { Me } from "@elora/shared-types";
import { Camera } from "lucide-react-native";
import { useState } from "react";
import { failed, pickMedia, upload } from "@/lib/data";
import { Avatar, Button, Row } from "./ui";
export function PhotoPick({ me, onPicked }: { me: Me; onPicked: (media_id: string) => void }) {
  const [uri, setUri] = useState<string | null>(null), [busy, setBusy] = useState(false);
  return <Row gap={16}><Avatar id={me.id} name={me.display_name} url={uri ?? me.avatar_url} size={92} /><Button small tone="quiet" icon={Camera} title="Choose a photo" busy={busy} onPress={async () => { const [p] = await pickMedia(false, 1); if (!p) return; setBusy(true); try { const m = await upload(p); setUri(p.uri); onPicked(m.id); } catch (e) { failed(e); } finally { setBusy(false); } }} /></Row>;
}
