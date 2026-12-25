import { Arima, Manjari, Mukta, Mukta_Malar } from "next/font/google";
import type { Metadata, Viewport } from "next";
import { Providers } from "@/components/providers";
import "./globals.css";

const mukta = Mukta({ subsets: ["latin", "devanagari"], weight: ["400", "500", "600", "700"], variable: "--font-mukta" });
const tamil = Mukta_Malar({ subsets: ["tamil"], weight: ["400", "500", "600", "700"], variable: "--font-tamil", preload: false });
const malayalam = Manjari({ subsets: ["malayalam"], weight: ["400", "700"], variable: "--font-malayalam", preload: false });
const arima = Arima({ subsets: ["latin", "tamil", "malayalam"], variable: "--font-arima" });

export const metadata: Metadata = {
  title: { default: "Elora", template: "%s · Elora" },
  description: "Closer hearts. Timeless bonds. A private home for your family.",
  robots: { index: false, follow: false },
};
export const viewport: Viewport = {
  width: "device-width", initialScale: 1, viewportFit: "cover", interactiveWidget: "resizes-content",
  themeColor: [{ media: "(prefers-color-scheme: light)", color: "#F7F7F8" }, { media: "(prefers-color-scheme: dark)", color: "#000000" }],
};

// Runs before paint, so a dark-theme reader never sees a white flash.
const theme = `try{var t=localStorage.getItem("elora-theme");if(t!=="light"&&t!=="dark")t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.dataset.theme=t}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN" suppressHydrationWarning className={`${mukta.variable} ${tamil.variable} ${malayalam.variable} ${arima.variable}`}>
      <body>
        <script dangerouslySetInnerHTML={{ __html: theme }} />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
