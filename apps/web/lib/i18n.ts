"use client";
import { ok } from "@elora/api-client";
import { translate } from "@elora/core";
import { useQuery } from "@tanstack/react-query";
import type { Me } from "@elora/shared-types";
import { api } from "./session";

/** The signed-in person's language, read only if it's already known: buttons also appear before anyone signs in. */
export const useLang = () => useQuery<Me>({ queryKey: ["me"], enabled: false, queryFn: () => ok(api.GET("/api/v1/users/me")) }).data?.preferred_language ?? "en-IN";
export function useT() {
  const lang = useLang();
  return (s: string) => translate(s, lang);
}
