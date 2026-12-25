import { Marigold, Wordmark } from "@/components/marks";
/** Garlands over the door of the house you are about to enter. */
const STRANDS = [0.34, 0.52, 0.74, 0.58, 0.86, 0.46, 0.7, 0.5, 0.36];
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[1fr_minmax(30rem,38%)]">
      <div aria-hidden className="relative hidden overflow-hidden bg-deep lg:block">
        <div className="absolute inset-x-0 top-0 flex h-full justify-around">{STRANDS.map((h, i) => (
          <div key={i} className="relative w-8" style={{ height: `${h * 100}%` }}><span className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-turmeric/70" /><div className="relative flex h-full flex-col items-center justify-between">{Array.from({ length: Math.round(h * 17) }, (_, k) => <Marigold key={k} size={k % 2 ? 24 : 32} />)}<Marigold size={46} className="-mb-6" /></div></div>
        ))}</div>
      </div>
      <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-6 py-8 sm:px-8"><Wordmark /><div className="my-auto py-10">{children}</div></main>
    </div>
  );
}
