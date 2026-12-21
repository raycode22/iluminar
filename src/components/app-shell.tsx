"use client";

import Image from "next/image";
import { useRef, type KeyboardEvent } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  isDarkDaisyTheme,
  usePreferences,
} from "@/components/preferences-provider";
import { FluentIcon } from "@/components/fluent-icon";
import {
  AccountControl,
  useAccountSession,
} from "@/components/account-control";

const primaryNav = [
  { label: "News", href: "/", icon: "home" },
  { label: "Stories", href: "/stories", icon: "stories" },
  { label: "Categories", href: "/categories", icon: "coverage" },
  { label: "Publishers", href: "/publishers", icon: "sources" },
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
  onNavigate,
}: {
  href: string;
  label: string;
  icon: Parameters<typeof FluentIcon>[0]["name"];
  pathname: string;
  onNavigate?: () => void;
}) {
  const active = isActive(pathname, href);
  return (
    <li>
      <Link
        href={href}
        className="nav-link"
        aria-current={active ? "page" : undefined}
        onClick={onNavigate}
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
  const nextTheme = isDarkDaisyTheme(resolvedTheme)
    ? "iluminar-light"
    : "iluminar-dark";
  const nextThemeLabel = isDarkDaisyTheme(resolvedTheme)
    ? "Iluminar Light"
    : "Iluminar Dark";
  const account = useAccountSession();
  const mobileMenu = useRef<HTMLDetailsElement>(null);
  const workspaceMenu = useRef<HTMLDetailsElement>(null);
  const closeMenus = () => {
    mobileMenu.current?.removeAttribute("open");
    workspaceMenu.current?.removeAttribute("open");
  };
  // Every disclosure menu closes on Escape and returns focus to its summary.
  const onMenuKeyDown = (event: KeyboardEvent<HTMLDetailsElement>) => {
    if (event.key !== "Escape") return;
    const menu = event.currentTarget;
    if (!menu.open) return;
    event.preventDefault();
    menu.removeAttribute("open");
    menu.querySelector("summary")?.focus();
  };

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
              aria-label={`Switch to ${nextThemeLabel} theme`}
              title={`Switch to ${nextThemeLabel} theme`}
              onClick={() => setTheme(nextTheme)}
            >
              <FluentIcon
                className="action-icon"
                name={
                  isDarkDaisyTheme(resolvedTheme)
                    ? "weather_sunny"
                    : "weather_moon"
                }
              />
            </button>

            <details
              className="workspace-menu"
              ref={workspaceMenu}
              onKeyDown={onMenuKeyDown}
            >
              <summary>Workspace</summary>
              <div className="menu-panel">
                <p className="menu-panel-label">Editorial & operations</p>
                <ul>
                  {workspaceNav.map((item) => (
                    <NavLink
                      key={item.href}
                      {...item}
                      pathname={pathname}
                      onNavigate={closeMenus}
                    />
                  ))}
                </ul>
              </div>
            </details>

            <AccountControl session={account} variant="header" />

            <details
              className="mobile-nav"
              ref={mobileMenu}
              onKeyDown={onMenuKeyDown}
            >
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
                    <NavLink
                      key={item.href}
                      {...item}
                      pathname={pathname}
                      onNavigate={closeMenus}
                    />
                  ))}
                  <NavLink
                    href="/search"
                    label="Search"
                    icon="claims"
                    pathname={pathname}
                    onNavigate={closeMenus}
                  />
                </ul>
                <p className="menu-panel-label">Workspace</p>
                <ul>
                  {workspaceNav.map((item) => (
                    <NavLink
                      key={item.href}
                      {...item}
                      pathname={pathname}
                      onNavigate={closeMenus}
                    />
                  ))}
                </ul>
                <AccountControl
                  session={account}
                  variant="mobile"
                  onNavigate={closeMenus}
                />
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
              <Link href="/publishers">Publishers</Link>
              <Link href="/search">Search</Link>
              <Link href="/methodology">Methodology</Link>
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
              {account.state.status === "authenticated" ? (
                <Link href="/account">Account</Link>
              ) : null}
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
