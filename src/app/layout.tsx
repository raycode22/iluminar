import type { Metadata } from "next";
import { Atkinson_Hyperlegible } from "next/font/google";
import "./globals.css";
import { PreferencesProvider } from "@/components/preferences-provider";
import { AppShell } from "@/components/app-shell";

const atkinson = Atkinson_Hyperlegible({
  variable: "--font-atkinson",
  subsets: ["latin"],
  weight: ["400", "700"],
});

export const metadata: Metadata = {
  title: "Iluminar",
  description: "Philippine news intelligence and media-framing",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${atkinson.variable} h-full antialiased`}
    >
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html:
              "(function(){try{var t=localStorage.getItem('iluminar-theme');var a=['light','dark','corporate','nord','silk','business','forest','coffee','dracula'];var d=a.indexOf(t)>=0?t:(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');document.documentElement.dataset.theme=d;var p=localStorage.getItem('iluminar-density');document.documentElement.dataset.density=p==='compact'||p==='spacious'||p==='comfortable'?p:'comfortable'}catch(e){}})();",
          }}
        />
      </head>
      <body className="min-h-full">
        <PreferencesProvider>
          <AppShell>{children}</AppShell>
        </PreferencesProvider>
      </body>
    </html>
  );
}
