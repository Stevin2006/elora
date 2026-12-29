"use client";
import type { Post } from "@elora/shared-types";
import { useMe, useTree } from "@/lib/data";
import { useT } from "@/lib/i18n";

export function PostMentions({ value, onChange, existing = [] }: {
  value: string[]; onChange: (ids: string[]) => void; existing?: Post["mentions"];
}) {
  const t = useT(), me = useMe().data, tree = useTree().data;
  const names = new Map(existing.map((m) => [m.id, m.name]));
  for (const person of tree?.nodes ?? []) {
    if (person.user_id && person.user_id !== me?.id) names.set(person.user_id, person.name);
  }
  if (!names.size) return null;
  return <fieldset className="mt-3">
    <legend className="mb-2 font-semibold">{t("Tag relatives")} ({value.length}/30)</legend>
    <div className="flex max-h-48 flex-wrap gap-x-5 gap-y-1 overflow-y-auto">
      {[...names].map(([id, name]) => <label key={id} className="flex min-h-10 cursor-pointer items-center gap-2">
        <input type="checkbox" className="size-5 accent-primary" checked={value.includes(id)}
          disabled={value.length >= 30 && !value.includes(id)}
          onChange={(e) => onChange(e.target.checked ? [...value, id] : value.filter((v) => v !== id))} />{name}
      </label>)}
    </div>
  </fieldset>;
}
