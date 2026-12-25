"use client";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { Feed } from "@/components/feed";
import { StoryGrid } from "@/components/story-grid";
import { buttonClass, Empty, Loaded, Page, Tabs } from "@/components/ui";
import { api, ok } from "@/lib/data";
import { useT } from "@/lib/i18n";
export default function SavedPage() {
  const t = useT(), [tab, setTab] = useState<"posts" | "memories" | "stories">("posts"), stories = useQuery({ queryKey: ["stories", "saved"], enabled: tab === "stories", queryFn: () => ok(api.GET("/api/v1/stories", { params: { query: { saved: true } } })) });
  return (
    <Page title={t("Saved")} intro="Only you can see what you've saved.">
      <Tabs label="What you saved" value={tab} onChange={setTab} options={[["posts", "All posts"], ["memories", "Memories"], ["stories", "Stories"]]} />
      <div className="mt-5">{tab !== "stories" ? <Feed saved kind={tab === "memories" ? "memories" : "all"} />
        : <Loaded query={stories}>{(l) => l.length ? <StoryGrid stories={l} /> : <Empty title="No saved stories" action={<Link href="/heritage" className={buttonClass()}>Open Heritage</Link>}>Open a story and choose Save story from its menu.</Empty>}</Loaded>}</div>
    </Page>
  );
}
