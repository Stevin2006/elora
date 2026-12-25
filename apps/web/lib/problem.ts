import { useEffect } from "react";
import { create } from "zustand";

export interface Problem { text: string; title?: string; action?: { label: string; run: () => void } }
/** Problems waiting to be read, oldest first. */
export const useProblems = create<{ list: Problem[] }>(() => ({ list: [] }));
/** Shows a problem in the pop-up. The same message is never queued twice, so a lost connection doesn't stack them. */
export const problem = (text: string, more: Omit<Problem, "text"> = {}) =>
  useProblems.setState((s) => (s.list.some((p) => p.text === text) ? s : { list: [...s.list, { text, ...more }] }));
export const closeProblem = () => useProblems.setState((s) => ({ list: s.list.slice(1) }));
/** Shows a message kept in state, each time it changes. */
export function useProblem(text: string | null | undefined) { useEffect(() => { if (text) problem(text); }, [text]); }
