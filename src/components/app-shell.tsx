"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  isDarkDaisyTheme,
  usePreferences,
} from "@/components/preferences-provider";
import { FluentIcon } from "@/components/fluent-icon";

const primaryNav = [
  { label: "News", href: "/", icon: "home" },
  { label: "Stories", href: "/stories", icon: "stories" },
  { label: "Categories", href: "/categories", icon: "coverage" },
  { label: "Media landscape", href: "/landscape", icon: "landscape" },
  { label: "Coverage", href: "/coverage", icon: "framing" },
] as const;

const workspaceNav = [
  { label: "Articles", href: "/articles", icon: "stories" },
  { label: "Framing", href: "/framing", icon: "framing" },
  { label: "Ownership", href: "/ownership", icon: "ownership" },
  { label: "Claims", href: "/claims", icon: "claims" },
  { label: "Sources", href: "/sources", icon: "sources" },
  { label: "Operations", href: "/operations", icon: "settings" },
  { label: "Settings", href: "/settings", icon: "settings" },
] as const;

function isActive(pathname: string, href: string) {
  return href === "/"
    ? pathname === "/"
    : pathname === href || pathname.startsWith(`${href}/`);
}

function NavLink({
  href,
  label,
  icon,
  pathname,
}: {
  href: string;
  label: string;
  icon: Parameters<typeof FluentIcon>[0]["name"];
  pathname: string;
}) {
  const active = isActive(pathname, href);
  return (
    <li>
      <Link
        href={href}
        className="nav-link"
        aria-current={active ? "page" : undefined}
      >
        <FluentIcon className="nav-icon" name={icon} />
        <span>{label}</span>
      </Link>
    </li>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { resolvedTheme, setTheme } = usePreferences();
  const pathname = usePathname();
  const nextTheme = isDarkDaisyTheme(resolvedTheme) ? "light" : "dark";

  return (
    <div className="site-frame">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <header className="site-header">
        <div className="site-header-inner">
          <Link className="site-brand" href="/" aria-label="Iluminar home">
            <Image
              className="brand-mark"
              src="/iluminar-icon.png"
              alt=""
              width={36}
              height={36}
            />
            <span className="brand-word">Iluminar</span>
          </Link>

          <nav className="primary-nav" aria-label="Primary navigation">
            <ul>
              {primaryNav.map((item) => (
                <NavLink key={item.href} {...item} pathname={pathname} />
              ))}
            </ul>
          </nav>

          <div className="header-actions">
            <Link
              className="icon-button"
              href="/search"
              aria-label="Search news"
              title="Search news"
            >
              <FluentIcon className="action-icon" name="claims" />
            </Link>
            <button
              type="button"
              className="icon-button"
              aria-label={`Switch to ${nextTheme} theme`}
              title={`Switch to ${nextTheme} theme`}
              onClick={() => setTheme(nextTheme)}
            >
              <FluentIcon
                className="action-icon"
                name={
                  resolvedTheme === "dark" ? "weather_sunny" : "weather_moon"
                }
              />
            </button>

            <details className="workspace-menu">
              <summary>Workspace</summary>
              <div className="menu-panel">
                <p className="menu-panel-label">Editorial & operations</p>
                <ul>
                  {workspaceNav.map((item) => (
                    <NavLink key={item.href} {...item} pathname={pathname} />
                  ))}
                </ul>
              </div>
            </details>

            <details className="mobile-nav">
              <summary
                className="icon-button mobile-nav-toggle"
                aria-label="Open navigation menu"
              >
                <span className="menu-bars" aria-hidden="true" />
              </summary>
              <div className="menu-panel mobile-menu-panel">
                <p className="menu-panel-label">Read</p>
                <ul>
                  {primaryNav.map((item) => (
                    <NavLink key={item.href} {...item} pathname={pathname} />
                  ))}
                  <NavLink
                    href="/search"
                    label="Search"
                    icon="claims"
                    pathname={pathname}
                  />
                </ul>
                <p className="menu-panel-label">Workspace</p>
                <ul>
                  {workspaceNav.map((item) => (
                    <NavLink key={item.href} {...item} pathname={pathname} />
                  ))}
                </ul>
              </div>
            </details>
          </div>
        </div>
      </header>

      <main id="main-content" className="site-main">
        {children}
      </main>

      <footer className="site-footer">
        <div className="site-footer-inner">
          <div className="site-footer-brand">
            <p className="footer-wordmark">Iluminar</p>
            <p>
              Philippine news intelligence and media-framing. Separate
              observations, never one bias score.
            </p>
            <p className="footer-fineprint">
              Monitored sample only. Iluminar does not claim complete coverage
              of Philippine media.
            </p>
          </div>
          <nav className="footer-links" aria-label="Explore Iluminar">
            <div>
              <p className="menu-panel-label">Read</p>
              <Link href="/stories">Stories</Link>
              <Link href="/categories">Categories</Link>
              <Link href="/search">Search</Link>
              <Link href="/demo">Demo tour</Link>
            </div>
            <div>
              <p className="menu-panel-label">Intelligence</p>
              <Link href="/landscape">Media landscape</Link>
              <Link href="/coverage">Coverage</Link>
              <Link href="/framing">Framing</Link>
              <Link href="/ownership">Ownership</Link>
              <Link href="/claims">Claims</Link>
            </div>
            <div>
              <p className="menu-panel-label">Work</p>
              <Link href="/operations">Operations</Link>
              <Link href="/sources">Sources</Link>
              <Link href="/settings">Settings</Link>
            </div>
          </nav>
        </div>
      </footer>
    </div>
  );
}
