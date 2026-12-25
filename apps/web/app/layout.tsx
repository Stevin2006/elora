import { Anek_Bangla, Anek_Devanagari, Anek_Gujarati, Anek_Gurmukhi, Anek_Kannada, Anek_Latin, Anek_Malayalam, Anek_Odia, Anek_Tamil, Anek_Telugu } from "next/font/google";
import type { Metadata, Viewport } from "next";
import { Providers } from "@/components/providers";
import "./globals.css";

// One family, drawn for every Indian script together, so a Tamil name and an English one sit naturally in the same line.
const latin = Anek_Latin({ subsets: ["latin"], axes: ["wdth"], variable: "--font-latin" });
const tamil = Anek_Tamil({ subsets: ["tamil"], axes: ["wdth"], variable: "--font-tamil", preload: false });
const malayalam = Anek_Malayalam({ subsets: ["malayalam"], axes: ["wdth"], variable: "--font-malayalam", preload: false });
const devanagari = Anek_Devanagari({ subsets: ["devanagari"], axes: ["wdth"], variable: "--font-devanagari", preload: false });
// Languages a chat can be translated into. A browser fetches one only when its letters appear.
const telugu = Anek_Telugu({ subsets: ["telugu"], variable: "--font-telugu", preload: false });
const kannada = Anek_Kannada({ subsets: ["kannada"], variable: "--font-kannada", preload: false });
const gujarati = Anek_Gujarati({ subsets: ["gujarati"], variable: "--font-gujarati", preload: false });
const bangla = Anek_Bangla({ subsets: ["bengali"], variable: "--font-bangla", preload: false });
const gurmukhi = Anek_Gurmukhi({ subsets: ["gurmukhi"], variable: "--font-gurmukhi", preload: false });
const odia = Anek_Odia({ subsets: ["oriya"], variable: "--font-odia", preload: false });
const fonts = [latin, tamil, malayalam, devanagari, telugu, kannada, gujarati, bangla, gurmukhi, odia].map((f) => f.variable).join(" ");

export const metadata: Metadata = {
  title: { default: "Elora", template: "%s · Elora" },
  description: "Closer hearts. Timeless bonds. A private home for your family.",
  robots: { index: false, follow: false },
};
export const viewport: Viewport = {
  width: "device-width", initialScale: 1, viewportFit: "cover", interactiveWidget: "resizes-content",
  themeColor: [{ media: "(prefers-color-scheme: light)", color: "#FFFFFF" }, { media: "(prefers-color-scheme: dark)", color: "#000000" }],
};

// Runs before paint, so a dark-theme reader never sees a white flash.
const theme = `try{var t=localStorage.getItem("elora-theme");if(t!=="light"&&t!=="dark")t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.dataset.theme=t}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN" suppressHydrationWarning className={fonts}>
      <body>
        <script dangerouslySetInnerHTML={{ __html: theme }} />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
