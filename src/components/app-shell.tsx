"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  isDarkDaisyTheme,
  usePreferences,
} from "@/components/preferences-provider";
import { FluentIcon } from "@/components/fluent-icon";

const navItems = [
  { label: "Dashboard", href: "/", icon: "home" },
  { label: "Articles", href: "/articles", icon: "stories" },
  { label: "Stories", href: "/stories", icon: "stories" },
  { label: "Operations", href: "/operations", icon: "settings" },
  { label: "Sources", href: "/sources", icon: "sources" },
  { label: "Media Landscape", href: "/landscape", icon: "landscape" },
  { label: "Coverage", href: "/coverage", icon: "coverage" },
  { label: "Framing", href: "/framing", icon: "framing" },
  { label: "Ownership", href: "/ownership", icon: "ownership" },
  { label: "Claims", href: "/claims", icon: "claims" },
  { label: "Settings", href: "/settings", icon: "settings" },
] as const;

const pageTitles: Record<string, string> = {
  "/": "Today's overview",
  "/articles": "Latest ingested articles",
  "/stories": "Story coverage comparison",
  "/operations": "Ingestion operations",
  "/sources": "Source registry",
  "/landscape": "Media Landscape",
  "/coverage": "Coverage analysis",
  "/framing": "Headline and framing matrix",
  "/ownership": "Ownership and Conflict Watch",
  "/claims": "Claim analysis",
  "/settings": "Settings",
};

export function AppShell({ children }: { children: React.ReactNode }) {
  const { resolvedTheme, setTheme } = usePreferences();
  const pathname = usePathname();
  const nextTheme = isDarkDaisyTheme(resolvedTheme) ? "light" : "dark";

  return (
    <div className="app-shell">
      <aside className="sidebar" aria-label="Primary navigation">
        <Link className="brand" href="/" aria-label="Iluminar dashboard">
          <Image
            className="brand-mark"
            src="/iluminar-icon.png"
            alt=""
            width={36}
            height={36}
          />
          <span>Iluminar</span>
        </Link>
        <nav aria-label="Primary navigation">
          <ul className="menu menu-sm nav-list">
            {navItems.map(({ label, href, icon }) => (
              <li key={label}>
                <Link
                  href={href}
                  className={`nav-link${pathname === href ? " menu-active" : ""}`}
                  aria-current={pathname === href ? "page" : undefined}
                >
                  <FluentIcon className="nav-icon" name={icon} />
                  <span>{label}</span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </aside>

      <main className="main-area">
        <header className="navbar topbar">
          <div>
            <p className="eyebrow">Philippine media intelligence</p>
            <h1>
              {pageTitles[pathname] ??
                (pathname.startsWith("/sources/")
                  ? "Source registry"
                  : "Philippine media intelligence")}
            </h1>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-circle theme-toggle"
            aria-label={`Switch to ${nextTheme} theme`}
            title={`Switch to ${nextTheme} theme`}
            onClick={() => setTheme(nextTheme)}
          >
            <FluentIcon
              className="theme-toggle-icon"
              name={resolvedTheme === "dark" ? "weather_sunny" : "weather_moon"}
            />
          </button>
        </header>
        <div className="content">{children}</div>
      </main>
    </div>
  );
}
