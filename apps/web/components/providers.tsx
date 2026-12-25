"use client";
import { QueryClientProvider } from "@tanstack/react-query";
import { MotionConfig } from "motion/react";
import { useState, type ReactNode } from "react";
import { Toaster } from "sonner";
import { makeQueryClient } from "@/lib/data";

export function Providers({ children }: { children: ReactNode }) {
  const [qc] = useState(makeQueryClient);
  return (
    <QueryClientProvider client={qc}>
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
      <Toaster position="top-center" toastOptions={{ style: { background: "var(--surface)", color: "var(--text)", border: "1px solid var(--line)", borderRadius: 18, font: "inherit", fontSize: "1rem" } }} />
    </QueryClientProvider>
  );
}
