import type { Metadata } from "next";
import { Manrope } from "next/font/google";
import "./globals.css";
import { PreferencesProvider } from "@/components/preferences-provider";
import { AppShell } from "@/components/app-shell";

const manrope = Manrope({
  variable: "--font-manrope",
  subsets: ["latin"],
  display: "swap",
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
      className={`${manrope.variable} h-full antialiased`}
    >
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html:
              "(function(){try{var t=localStorage.getItem('iluminar-theme');var a=['iluminar-light','iluminar-dark','editorial-paper','coastal-sage','ocean-slate','midnight-indigo'];var d=a.indexOf(t)>=0?t:(matchMedia('(prefers-color-scheme: dark)').matches?'iluminar-dark':'iluminar-light');document.documentElement.dataset.theme=d;var p=localStorage.getItem('iluminar-density');document.documentElement.dataset.density=p==='compact'||p==='spacious'||p==='comfortable'?p:'comfortable'}catch(e){}})();",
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
