"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { usePreferences } from "@/components/preferences-provider";

const navItems = [
  ["Dashboard", "/"],
  ["Stories", "/stories"],
  ["Sources", "/sources"],
  ["Media Landscape", "/landscape"],
  ["Coverage", "/coverage"],
  ["Framing", "/framing"],
  ["Ownership", "/ownership"],
  ["Claims", "/claims"],
] as const;

const pageTitles: Record<string, string> = {
  "/": "Today's overview",
  "/stories": "Story coverage comparison",
  "/sources": "Source registry",
  "/landscape": "Media Landscape",
  "/coverage": "Coverage analysis",
  "/framing": "Headline and framing matrix",
  "/ownership": "Ownership and Conflict Watch",
  "/claims": "Claim analysis",
};

export function AppShell({ children }: { children: React.ReactNode }) {
  const { theme, density, setTheme, setDensity } = usePreferences();
  const pathname = usePathname();

  return (
    <div className="app-shell">
      <aside className="sidebar" aria-label="Primary navigation">
        <Link className="brand" href="/" aria-label="Iluminar dashboard">
          <span className="brand-mark" aria-hidden="true">
            I
          </span>
          <span>Iluminar</span>
        </Link>
        <nav className="nav-list">
          {navItems.map(([label, href]) => (
            <Link
              key={label}
              href={href}
              className="nav-link"
              aria-current={pathname === href ? "page" : undefined}
            >
              {label}
            </Link>
          ))}
        </nav>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div>
            <p className="eyebrow">Philippine media intelligence</p>
            <h1>
              {pageTitles[pathname] ??
                (pathname.startsWith("/sources/")
                  ? "Source registry"
                  : "Philippine media intelligence")}
            </h1>
          </div>
          <div className="preferences" aria-label="Display preferences">
            <label>
              <span className="sr-only">Appearance</span>
              <select
                value={theme}
                onChange={(event) =>
                  setTheme(event.target.value as typeof theme)
                }
              >
                <option value="system">System</option>
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </select>
            </label>
            <label>
              <span className="sr-only">Density</span>
              <select
                value={density}
                onChange={(event) =>
                  setDensity(event.target.value as typeof density)
                }
              >
                <option value="compact">Compact</option>
                <option value="comfortable">Comfortable</option>
                <option value="spacious">Spacious</option>
              </select>
            </label>
          </div>
        </header>
        <div className="content">{children}</div>
      </main>
    </div>
  );
}
