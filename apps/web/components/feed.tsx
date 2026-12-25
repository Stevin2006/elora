"use client";
import type { components } from "@elora/shared-types";
import { useInfiniteQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { api, ok, useFamilies } from "@/lib/data";
import { PostCard } from "./post";
import { buttonClass, Empty, LoadFailed, Skeleton } from "./ui";

type FeedPage = components["schemas"]["FeedPage"];
export type Kind = "all" | "moments" | "announcements" | "memories" | "events";
export function Feed({ family, kind = "all", order = "latest", saved }: { family?: string; kind?: Kind; order?: "latest" | "meaningful"; saved?: boolean }) {
  const families = useFamilies().data;
  const q = useInfiniteQuery({
    queryKey: ["feed", family ?? "all", kind, order, !!saved], initialPageParam: "", getNextPageParam: (p: FeedPage) => p.next_cursor ?? undefined,
    queryFn: ({ pageParam }): Promise<FeedPage> => ok(api.GET("/api/v1/feed", { params: { query: { family_id: family, kind: kind === "all" ? undefined : kind, saved, order, cursor: pageParam || undefined } } })),
  });
  const end = useRef<HTMLDivElement>(null);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = q;
  useEffect(() => { const el = end.current; if (!el || !hasNextPage) return; const o = new IntersectionObserver((x) => { if (x[0]?.isIntersecting && !isFetchingNextPage) void fetchNextPage(); }, { rootMargin: "600px" }); o.observe(el); return () => o.disconnect(); }, [hasNextPage, isFetchingNextPage, fetchNextPage]);
  const posts = q.data?.pages.flatMap((p) => p.items);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      {q.error && !posts ? <LoadFailed error={q.error} retry={() => void q.refetch()} />
        : !posts ? <div role="status" aria-label="Loading posts" className="grid gap-5"><Skeleton className="h-64 rounded-card" /><Skeleton className="h-40 rounded-card" /></div>
        : posts.length ? posts.map((p, i) => <PostCard key={p.id} post={p} index={i} />)
        : families?.length === 0 ? <Empty title="Bring your family in" action={<Link href="/families" className={buttonClass()}>Create or join a family</Link>}>Posts, calls and stories all start with a family.</Empty>
        : saved ? <Empty title={kind === "all" ? "Nothing saved yet" : "No saved memories"}>Save a post from its menu to find it here later.</Empty>
        : kind !== "all" ? <Empty title="None of these yet">Choose All to see everything your family has shared.</Empty>
        : <Empty title="It's quiet here">Be the first to share something. A photo of lunch counts.</Empty>}
      <div ref={end} />{isFetchingNextPage && <Skeleton className="h-40 rounded-card" />}
      {posts && posts.length > 4 && !hasNextPage && <p className="py-4 text-center text-muted">That's everything. Maybe call someone?</p>}
    </div>
  );
}
