"use client";

import Link from "next/link";
import { usePreferences } from "@/components/preferences-provider";

const navItems = [
  ["Dashboard", "/"],
  ["Stories", "/stories"],
  ["Media Landscape", "/landscape"],
  ["Coverage", "/coverage"],
  ["Claims", "/claims"],
] as const;

export function AppShell({ children }: { children: React.ReactNode }) {
  const { theme, density, setTheme, setDensity } = usePreferences();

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
              aria-current={href === "/" ? "page" : undefined}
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
            <h1>Today&apos;s overview</h1>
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
