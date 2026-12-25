/** Carries a question from the home page to April without putting it in the address, where it would stay in the history. */
let waiting: string | null = null;
export const handOver = (q: string) => { waiting = q; };
export const takeOver = () => { const q = waiting; waiting = null; return q; };
