"use client";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, CalendarDays, Drama, LogOut, Phone, Settings, Sparkle, Users } from "lucide-react";
import Link from "next/link";
import { PostCard } from "@/components/post";
import { Avatar, Button, buttonClass, Empty, Loaded, Page } from "@/components/ui";
import { api, ok, useMe } from "@/lib/data";
import { fullDate } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { signOut } from "@/lib/session";
const LINKS = [["/families", "Families", Users], ["/calls", "Calls", Phone], ["/heritage", "Heritage", BookOpen], ["/echo", "Echo", Drama], ["/events", "Events", CalendarDays], ["/memories", "Memories", Sparkle], ["/settings", "Settings", Settings]] as const;
export default function ProfilePage() {
  const me = useMe().data!, t = useT(), posts = useQuery({ queryKey: ["feed", "author", me.id], queryFn: () => ok(api.GET("/api/v1/feed", { params: { query: { author_id: me.id } } })) });
  return (
    <Page title={t("Profile")}>
      <div className="mb-6 flex items-center gap-5"><Avatar id={me.id} name={me.display_name} url={me.avatar_url} size={96} /><div className="min-w-0 flex-1"><h2 className="text-[1.5rem]">{me.display_name}</h2>{me.bio && <p>{me.bio}</p>}{me.birth_date && <p className="text-muted">Born {fullDate(me.birth_date)}</p>}</div><Link href="/settings" className={buttonClass("soft") + " max-sm:hidden"}>Edit profile</Link></div>
      <nav aria-label="Your things" className="mb-8 grid grid-cols-2 gap-2 lg:hidden">{LINKS.map(([href, name, Icon]) => <Link key={href} href={href} className="flex min-h-14 items-center gap-3 rounded-[18px] bg-sunken px-4 font-semibold"><Icon className="size-5 text-primary" aria-hidden />{t(name)}</Link>)}<Button tone="danger" icon={LogOut} className="min-h-14 justify-start px-4" onClick={() => signOut()}>Sign out</Button></nav>
      <h2 className="mb-4 text-[1.3rem]">Your posts</h2><Loaded query={posts}>{(p) => p.items.length ? <div className="grid gap-5">{p.items.map((x, i) => <PostCard key={x.id} post={x} index={i} />)}</div> : <Empty title="You haven't shared anything yet" action={<Link href="/" className={buttonClass()}>Share something</Link>} />}</Loaded>
    </Page>
  );
}
