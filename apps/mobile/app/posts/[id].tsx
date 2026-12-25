import { ago } from "@elora/core";
import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Flag, Send, Trash2 } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ReportSheet, type Target } from "@/components/parts";
import { PostCard } from "@/components/post";
import { Avatar, Button, H, IconBtn, Input, Loaded, Row, Screen, T, useC } from "@/components/ui";
import { api, ok, useAct } from "@/lib/data";
export default function PostPage() {
  const { id } = useLocalSearchParams<{ id: string }>(), at = { params: { path: { post_id: id } } }, router = useRouter(), c = useC(), edge = useSafeAreaInsets(), [text, setText] = useState(""), [reply, setReply] = useState<{ id: string; name: string } | null>(null), [report, setReport] = useState<Target | null>(null);
  const post = useQuery({ queryKey: ["post", id], queryFn: () => ok(api.GET("/api/v1/posts/{post_id}", at)) }), q = useQuery({ queryKey: ["comments", id], queryFn: () => ok(api.GET("/api/v1/posts/{post_id}/comments", at)) }), refresh = [["comments", id], ["post", id], ["feed"]];
  const send = useAct(() => ok(api.POST("/api/v1/posts/{post_id}/comments", { ...at, body: { body: text.trim(), parent_id: reply?.id ?? null } })), { refresh, onDone: () => { setText(""); setReply(null); } }), remove = useAct((comment_id: string) => ok(api.DELETE("/api/v1/comments/{comment_id}", { params: { path: { comment_id } } })), { refresh });
  const all = q.data ?? [], thread = all.filter((x) => !x.parent_id).flatMap((x) => [x, ...all.filter((r) => r.parent_id === x.id)]);
  return <Screen back title="Post" onRefresh={() => Promise.all([post.refetch(), q.refetch()])} footer={<KeyboardStickyView offset={{ opened: edge.bottom }}><View style={{ backgroundColor: c.bg, padding: 10, paddingBottom: edge.bottom + 10, borderTopWidth: 1, borderColor: c.line }}>{reply && <Row><T size={15} color="muted" style={{ flex: 1, paddingLeft: 8 }}>Replying to {reply.name}</T><Button small tone="quiet" title="Cancel" onPress={() => setReply(null)} /></Row>}<Row gap={6}><Input accessibilityLabel="Comment" placeholder="Write a comment" value={text} onChangeText={setText} maxLength={2000} style={{ flex: 1, borderRadius: 25 }} /><IconBtn tone="solid" label="Send comment" icon={Send} disabled={!text.trim() || send.isPending} onPress={() => send.mutate(undefined)} /></Row></View></KeyboardStickyView>}>
    <Loaded query={post}>{(p) => <PostCard post={p} detail onDeleted={() => router.replace("/")} />}</Loaded><H>Comments</H>
    <Loaded query={q}>{() => thread.length ? <View style={{ gap: 18 }}>{thread.map((x) => <Row key={x.id} style={{ alignItems: "flex-start", marginLeft: x.parent_id ? 40 : 0 }}><Avatar id={x.author.id} name={x.author.name} url={x.author.avatar_url} size={38} /><View style={{ flex: 1 }}><T weight={600}>{x.author.name}</T><T color={x.deleted ? "muted" : "text"}>{x.deleted ? "Comment deleted" : x.body}</T><Row gap={6}><T size={15} color="muted">{ago(x.created_at)}</T>{!x.deleted && <Button small tone="quiet" title="Reply" onPress={() => setReply({ id: x.parent_id ?? x.id, name: x.author.name })} />}</Row></View>{!x.deleted && (x.mine ? <IconBtn label="Delete comment" icon={Trash2} size={19} onPress={() => remove.mutate(x.id)} /> : <IconBtn label="Report comment" icon={Flag} size={19} onPress={() => setReport({ target_type: "COMMENT", target_id: x.id })} />)}</Row>)}</View> : <T color="muted">No comments yet.</T>}</Loaded><ReportSheet target={report} onClose={() => setReport(null)} /></Screen>;
}
