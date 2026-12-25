import { Suspense } from "react";
import { Shell } from "@/components/shell";
export default function Layout({ children }: { children: React.ReactNode }) { return <Suspense><Shell>{children}</Shell></Suspense>; }
