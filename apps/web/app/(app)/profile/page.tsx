"use client";
import { useQuery } from "@tanstack/react-query";
import { LogOut, Settings, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { MyUsername } from "@/components/friends";
import { PostCard } from "@/components/post";
import { Avatar, Button, buttonClass, Empty, Loaded, Page } from "@/components/ui";
import { api, ok, useMe } from "@/lib/data";
import { fullDate } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { signOut } from "@/lib/session";
export default function ProfilePage() {
  const me = useMe().data!, t = useT(), posts = useQuery({ queryKey: ["feed", "author", me.id], queryFn: () => ok(api.GET("/api/v1/feed", { params: { query: { author_id: me.id } } })) });
  return (
    <Page title={me.display_name}>
      <div className="mb-6 flex items-center gap-5"><Avatar id={me.id} name={me.display_name} url={me.avatar_url} size={96} /><div className="min-w-0 flex-1"><MyUsername name={me.username} className="-my-1 font-semibold" />{me.bio && <p>{me.bio}</p>}{me.birth_date && <p className="text-muted">Born {fullDate(me.birth_date)}</p>}</div></div>
      <nav aria-label="Your things" className="mb-10 flex flex-wrap gap-2"><Link href="/settings" className={buttonClass("soft")}><Settings className="size-5" aria-hidden />{t("Settings")}</Link><Link href="/settings?view=privacy" className={buttonClass("soft")}><ShieldCheck className="size-5" aria-hidden />Privacy</Link><Button tone="quiet" icon={LogOut} onClick={() => signOut()}>Sign out</Button></nav>
      <h2 className="mb-4 text-[1.3rem]">Your posts</h2><Loaded query={posts}>{(p) => p.items.length ? <div className="grid gap-5">{p.items.map((x, i) => <PostCard key={x.id} post={x} index={i} />)}</div> : <Empty title="You haven't shared anything yet" action={<Link href="/" className={buttonClass()}>Share something</Link>} />}</Loaded>
    </Page>
  );
}
