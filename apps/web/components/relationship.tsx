import type { Relationship } from "@elora/shared-types";
import { BadgeCheck, ChevronRight } from "lucide-react";
import { Avatar } from "./ui";
/** How two people connect, step by step, so the label can be checked rather than trusted. */
export function RelationshipPath({ r }: { r: Relationship }) {
  return (
    <div><p className="text-[1.15rem] leading-snug">{r.explanation}{r.native_label && <span className="text-muted"> · {r.native_label}</span>}</p>
      <ol className="mt-3 flex items-center gap-1 overflow-x-auto pb-2">{r.path.map((s, i) => <li key={s.person.id} className="flex shrink-0 items-center gap-1">{i > 0 && <ChevronRight className="size-4 text-muted" aria-hidden />}<span className="grid w-22 justify-items-center gap-1 text-center"><Avatar id={s.person.id} name={s.person.name} url={s.person.avatar_url} size={46} faded={s.person.is_deceased} /><span className="w-full truncate text-[0.95rem] font-medium leading-tight">{i === 0 ? "You" : s.person.name.split(" ")[0]}</span>{s.step && <span className="text-[0.88rem] leading-none text-muted">{s.step}</span>}</span></li>)}</ol>
      {r.verified && <p className="mt-1 flex items-center gap-1.5 text-[0.95rem] text-muted"><BadgeCheck className="size-4 text-success" aria-hidden />Every step confirmed by family</p>}</div>
  );
}
