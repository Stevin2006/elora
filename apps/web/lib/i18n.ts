"use client";
import { translate } from "@elora/core";
import { useMe } from "./data";

export function useT() {
  const lang = useMe().data?.preferred_language;
  return (s: string) => translate(s, lang);
}
