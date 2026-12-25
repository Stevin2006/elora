"use client";
import { ChevronRight, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FamilyForm } from "@/components/create-family";
import { Badge, Button, Empty, Loaded, Page } from "@/components/ui";
import { useFamilies } from "@/lib/data";
export default function FamiliesPage() {
  const q = useFamilies(), router = useRouter(), [open, setOpen] = useState(false);
  return (
    <Page title="Families" intro="You can belong to several families, like your mother's side and your father's. Each keeps its own posts and chat." actions={<Button icon={Plus} onClick={() => setOpen(true)}>New family</Button>}>
      <Loaded query={q}>{(list) => list.length ? <ul className="grid gap-3">{list.map((f, i) => <li key={f.id} className="rise" style={{ "--i": i } as React.CSSProperties}><Link href={`/families/${f.id}`} className="card flex items-center gap-4 p-5 transition-colors hover:bg-sunken"><span className="min-w-0 flex-1"><span className="flex items-center gap-2.5"><span className="display text-[1.3rem]">{f.name}</span>{f.role === "ADMIN" && <Badge>Admin</Badge>}</span>{f.description && <span className="block text-muted">{f.description}</span>}<span className="text-muted">{f.member_count} {f.member_count === 1 ? "person" : "people"}</span></span><ChevronRight className="text-muted" aria-hidden /></Link></li>)}</ul> : <Empty title="Start with one family" action={<Button onClick={() => setOpen(true)}>Create a family</Button>}>Create one and invite people, or open an invitation link someone sent you.</Empty>}</Loaded>
      <FamilyForm open={open} onClose={() => setOpen(false)} onDone={(f) => router.push(`/families/${f.id}`)} />
    </Page>
  );
}
