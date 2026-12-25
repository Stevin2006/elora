import { Anek_Devanagari, Anek_Latin, Anek_Malayalam, Anek_Tamil } from "next/font/google";
import type { Metadata, Viewport } from "next";
import { Providers } from "@/components/providers";
import "./globals.css";

// One family, drawn for every Indian script together, so a Tamil name and an English one sit naturally in the same line.
const latin = Anek_Latin({ subsets: ["latin"], axes: ["wdth"], variable: "--font-latin" });
const tamil = Anek_Tamil({ subsets: ["tamil"], axes: ["wdth"], variable: "--font-tamil", preload: false });
const malayalam = Anek_Malayalam({ subsets: ["malayalam"], axes: ["wdth"], variable: "--font-malayalam", preload: false });
const devanagari = Anek_Devanagari({ subsets: ["devanagari"], axes: ["wdth"], variable: "--font-devanagari", preload: false });

export const metadata: Metadata = {
  title: { default: "Elora", template: "%s · Elora" },
  description: "Closer hearts. Timeless bonds. A private home for your family.",
  robots: { index: false, follow: false },
};
export const viewport: Viewport = {
  width: "device-width", initialScale: 1, viewportFit: "cover", interactiveWidget: "resizes-content",
  themeColor: [{ media: "(prefers-color-scheme: light)", color: "#FFFFFF" }, { media: "(prefers-color-scheme: dark)", color: "#150C11" }],
};

// Runs before paint, so a dark-theme reader never sees a white flash.
const theme = `try{var t=localStorage.getItem("elora-theme");if(t!=="light"&&t!=="dark")t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.dataset.theme=t}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN" suppressHydrationWarning className={`${latin.variable} ${tamil.variable} ${malayalam.variable} ${devanagari.variable}`}>
      <body>
        <script dangerouslySetInnerHTML={{ __html: theme }} />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
