"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";

export type AccountSummary = {
  displayName: string;
  role: string;
};

type AccountState =
  | { status: "loading" }
  | { status: "anonymous" }
  | { status: "authenticated"; user: AccountSummary }
  | { status: "unavailable" };

export type AccountSession = {
  state: AccountState;
  signingOut: boolean;
  signOutError: string | null;
  signOut: () => Promise<void>;
};

function readAccount(payload: unknown): AccountSummary | null {
  if (typeof payload !== "object" || payload === null) return null;
  const data = (payload as { data?: unknown }).data;
  if (typeof data !== "object" || data === null) return null;
  const record = data as Record<string, unknown>;
  if (
    typeof record.displayName !== "string" ||
    record.displayName.trim() === "" ||
    typeof record.role !== "string"
  ) {
    return null;
  }
  return {
    displayName: record.displayName.slice(0, 200),
    role: record.role.slice(0, 40),
  };
}

function roleLabel(role: string) {
  return role.replaceAll("_", " ");
}

function initials(displayName: string) {
  const words = displayName.trim().split(/\s+/).slice(0, 2);
  const value = words.map((word) => word.charAt(0)).join("");
  return value ? value.toUpperCase() : "?";
}

/**
 * Reads the current session once per pathname. A 401 is an anonymous visitor,
 * not a failure; other failures are shown as unavailable instead of guessing.
 */
export function useAccountSession(): AccountSession {
  const router = useRouter();
  const pathname = usePathname();
  const [session, setSession] = useState<{
    pathname: string;
    state: AccountState;
  }>({ pathname, state: { status: "loading" } });
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/auth/me", {
          headers: { accept: "application/json" },
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (response.status === 401) {
          setSession({ pathname, state: { status: "anonymous" } });
          return;
        }
        if (!response.ok) {
          setSession({ pathname, state: { status: "unavailable" } });
          return;
        }
        const account = readAccount(await response.json());
        setSession({
          pathname,
          state: account
            ? { status: "authenticated", user: account }
            : { status: "unavailable" },
        });
      } catch {
        if (!controller.signal.aborted) {
          setSession({ pathname, state: { status: "unavailable" } });
        }
      }
    }
    void load();
    return () => controller.abort();
  }, [pathname]);

  // A result for a previous pathname is stale. Keep only a resolved identity
  // visible while revalidating; otherwise stay neutral instead of guessing.
  const state: AccountState =
    session.pathname === pathname || session.state.status === "authenticated"
      ? session.state
      : { status: "loading" };

  async function signOut() {
    setSigningOut(true);
    setSignOutError(null);
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) {
        setSignOutError("Sign out failed. Try again.");
        return;
      }
      setSession({ pathname: "/", state: { status: "anonymous" } });
      router.push("/");
      router.refresh();
    } catch {
      setSignOutError("Sign out failed. Try again.");
    } finally {
      setSigningOut(false);
    }
  }

  return { state, signingOut, signOutError, signOut };
}

function AccountMenu({ session }: { session: AccountSession }) {
  const { state, signingOut, signOutError, signOut } = session;
  const menu = useRef<HTMLDetailsElement>(null);
  const user = state.status === "authenticated" ? state.user : null;

  useEffect(() => {
    function onPointerDown(event: PointerEvent) {
      const element = menu.current;
      if (!element?.open) return;
      if (event.target instanceof Node && !element.contains(event.target)) {
        element.removeAttribute("open");
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, []);

  if (!user) return null;

  function onKeyDown(event: KeyboardEvent<HTMLDetailsElement>) {
    if (event.key !== "Escape") return;
    menu.current?.removeAttribute("open");
    menu.current?.querySelector("summary")?.focus();
  }

  return (
    <details className="account-menu" ref={menu} onKeyDown={onKeyDown}>
      <summary
        className="account-trigger"
        aria-label={`Account menu for ${user.displayName}`}
      >
        <span className="account-avatar" aria-hidden="true">
          {initials(user.displayName)}
        </span>
        <span className="account-name">{user.displayName}</span>
      </summary>
      <div className="menu-panel account-panel">
        <p className="menu-panel-label">Signed in</p>
        <p className="account-identity">
          <strong>{user.displayName}</strong>
          <span>{roleLabel(user.role)}</span>
        </p>
        <ul>
          <li>
            <Link
              className="nav-link"
              href="/account"
              onClick={() => menu.current?.removeAttribute("open")}
            >
              Account
            </Link>
          </li>
          {user.role === "administrator" ? (
            <li>
              <Link
                className="nav-link"
                href="/admin"
                onClick={() => menu.current?.removeAttribute("open")}
              >
                Control Center
              </Link>
            </li>
          ) : null}
          <li>
            <button
              type="button"
              className="nav-link account-sign-out"
              disabled={signingOut}
              onClick={() => {
                menu.current?.removeAttribute("open");
                void signOut();
              }}
            >
              {signingOut ? "Signing out…" : "Sign out"}
            </button>
          </li>
        </ul>
        {signOutError ? (
          <p className="account-error" role="alert">
            {signOutError}
          </p>
        ) : null}
      </div>
    </details>
  );
}

function AccountPending() {
  return (
    <span
      className="account-pending"
      aria-busy="true"
      aria-label="Loading account"
    >
      <span className="account-pending-mark" aria-hidden="true" />
      Account
    </span>
  );
}

function AccountHeader({ session }: { session: AccountSession }) {
  const { state } = session;
  if (state.status === "loading") return <AccountPending />;
  if (state.status === "anonymous") {
    return (
      <Link className="account-sign-in" href="/login">
        Sign in
      </Link>
    );
  }
  if (state.status === "unavailable") {
    return (
      <span className="account-unavailable" role="status">
        Account unavailable
      </span>
    );
  }
  return <AccountMenu session={session} />;
}

function AccountMobile({
  session,
  onNavigate,
}: {
  session: AccountSession;
  onNavigate?: () => void;
}) {
  const { state, signingOut, signOutError, signOut } = session;
  let content: ReactNode;
  if (state.status === "loading") {
    content = (
      <p className="account-mobile-status" aria-busy="true">
        Checking account…
      </p>
    );
  } else if (state.status === "anonymous") {
    content = (
      <Link className="nav-link" href="/login" onClick={onNavigate}>
        Sign in
      </Link>
    );
  } else if (state.status === "unavailable") {
    content = (
      <p className="account-mobile-status" role="status">
        Account unavailable
      </p>
    );
  } else {
    content = (
      <>
        <p className="account-mobile-identity">
          <strong>{state.user.displayName}</strong>
          <span>{roleLabel(state.user.role)}</span>
        </p>
        <ul>
          {state.user.role === "administrator" ? (
            <li>
              <Link className="nav-link" href="/admin" onClick={onNavigate}>
                Control Center
              </Link>
            </li>
          ) : null}
          <li>
            <button
              type="button"
              className="nav-link account-sign-out"
              disabled={signingOut}
              onClick={() => {
                onNavigate?.();
                void signOut();
              }}
            >
              {signingOut ? "Signing out…" : "Sign out"}
            </button>
          </li>
        </ul>
        {signOutError ? (
          <p className="account-error" role="alert">
            {signOutError}
          </p>
        ) : null}
      </>
    );
  }

  return (
    <div className="account-mobile">
      <p className="menu-panel-label">Account</p>
      {content}
    </div>
  );
}

export function AccountControl({
  session,
  variant,
  onNavigate,
}: {
  session: AccountSession;
  variant: "header" | "mobile";
  onNavigate?: () => void;
}) {
  if (variant === "mobile") {
    return <AccountMobile session={session} onNavigate={onNavigate} />;
  }
  return (
    <div className="account-control">
      <AccountHeader session={session} />
    </div>
  );
}
