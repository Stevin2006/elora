import { create } from "zustand";
/** An invitation being answered. Kept in memory only. */
export const useInvite = create<{ token: string | null }>(() => ({ token: null }));
