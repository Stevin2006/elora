import { Heart, Wordmark } from "@/components/marks";
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[1fr_minmax(30rem,38%)]">
      <div aria-hidden className="relative hidden overflow-hidden bg-deep lg:block">
        <Heart size={900} people="var(--deep)" className="absolute -left-40 top-1/2 max-w-none -translate-y-1/2 text-[#2f1766]" />
      </div>
      <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-6 py-8 sm:px-8"><Wordmark /><div className="my-auto py-10">{children}</div></main>
    </div>
  );
}
