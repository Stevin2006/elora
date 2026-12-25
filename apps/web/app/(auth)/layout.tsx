import { Kolam, Wordmark } from "@/components/kolam";
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[1fr_minmax(30rem,38%)]">
      <div aria-hidden className="relative hidden overflow-hidden bg-[#2b1260] lg:block">
        <Kolam size={1100} weight={1.1} className="absolute -left-40 top-1/2 max-w-none -translate-y-1/2 text-[#c4b0ff]" />
      </div>
      <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-6 py-8 sm:px-8"><Wordmark /><div className="my-auto py-10">{children}</div></main>
    </div>
  );
}
