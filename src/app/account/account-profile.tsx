"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import {
  isUnavailableFailure,
  readApiFailure,
  type ApiFailure,
} from "@/app/_lib/api-errors";
import { AccountSection } from "./account-section";
import {
  formatDate,
  parseProfile,
  roleLabel,
  type AccountProfile,
  type SessionIdentity,
} from "./account-api";

type ProfileState =
  | { kind: "loading" }
  | { kind: "ready"; profile: AccountProfile }
  | { kind: "error"; message: string; signIn: boolean };

type Notice = { tone: "success" | "error"; message: string };

const SIGN_IN_MESSAGE =
  "Your session has ended. Sign in again to manage your account.";
const UNAVAILABLE_MESSAGE =
  "The account service is not available in this deployment yet.";

function failureMessage(failure: ApiFailure) {
  if (failure.status === 401) return SIGN_IN_MESSAGE;
  if (failure.status === 403) {
    return "This account is not allowed to view these settings.";
  }
  if (isUnavailableFailure(failure)) return UNAVAILABLE_MESSAGE;
  return "Your profile could not be saved. Try again.";
}

export function AccountProfile({ initial }: { initial: SessionIdentity }) {
  const [state, setState] = useState<ProfileState>({ kind: "loading" });
  const [displayName, setDisplayName] = useState(initial.displayName);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/account/profile", {
          headers: { accept: "application/json" },
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (!response.ok) {
          const failure = await readApiFailure(response);
          setState({
            kind: "error",
            message:
              failure.status === 401
                ? SIGN_IN_MESSAGE
                : failure.status === 403
                  ? "This account is not allowed to view these settings."
                  : isUnavailableFailure(failure)
                    ? UNAVAILABLE_MESSAGE
                    : "Your profile could not be loaded. Try again.",
            signIn: failure.status === 401,
          });
          return;
        }
        const profile = parseProfile(await response.json());
        if (!profile) {
          setState({
            kind: "error",
            message: "The profile response had an unexpected shape.",
            signIn: false,
          });
          return;
        }
        setDisplayName(profile.displayName);
        setState({ kind: "ready", profile });
      } catch {
        if (!controller.signal.aborted) {
          setState({
            kind: "error",
            message: "Your profile could not be loaded. Try again.",
            signIn: false,
          });
        }
      }
    }
    void load();
    return () => controller.abort();
  }, []);

  async function saveDisplayName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice(null);
    const value = displayName.trim();
    if (value.length === 0 || value.length > 200) {
      setNotice({
        tone: "error",
        message: "Use a display name between 1 and 200 characters.",
      });
      return;
    }
    setSaving(true);
    try {
      const response = await fetch("/api/account/profile", {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify({ displayName: value }),
      });
      if (!response.ok) {
        const failure = await readApiFailure(response);
        setNotice({
          tone: "error",
          message:
            failure.status === 400
              ? "The display name was rejected. Use 1 to 200 characters."
              : failureMessage(failure),
        });
        return;
      }
      const profile = parseProfile(await response.json().catch(() => null));
      setState((current) =>
        current.kind === "ready"
          ? {
              kind: "ready",
              profile: profile ?? { ...current.profile, displayName: value },
            }
          : current,
      );
      setNotice({ tone: "success", message: "Display name saved." });
    } catch {
      setNotice({
        tone: "error",
        message: "Your profile could not be saved. Try again.",
      });
    } finally {
      setSaving(false);
    }
  }

  const profile = state.kind === "ready" ? state.profile : null;
  const identity: SessionIdentity = profile ?? initial;
  const memberSince =
    state.kind === "ready"
      ? formatDate(profile?.createdAt ?? null)
      : state.kind === "loading"
        ? "Loading…"
        : "Unavailable";

  return (
    <AccountSection
      id="account-profile-heading"
      title="Profile"
      description="This is the identity attached to your Iluminar session."
    >
      {state.kind === "loading" ? (
        <p role="status" aria-busy="true" className="m-0 text-sm opacity-70">
          Loading your profile…
        </p>
      ) : null}
      {state.kind === "error" ? (
        <p role="alert" className="registry-message registry-error m-0">
          {state.message}{" "}
          {state.signIn ? (
            <Link className="link" href="/login?next=%2Faccount">
              Sign in
            </Link>
          ) : null}
        </p>
      ) : null}

      <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
        <div>
          <dt className="opacity-70">Display name</dt>
          <dd className="m-0 font-semibold">{identity.displayName}</dd>
        </div>
        <div>
          <dt className="opacity-70">Email</dt>
          <dd className="m-0 break-all">{identity.email}</dd>
        </div>
        <div>
          <dt className="opacity-70">Role</dt>
          <dd className="m-0 capitalize">{roleLabel(identity.role)}</dd>
        </div>
        <div>
          <dt className="opacity-70">Member since</dt>
          <dd className="m-0">{memberSince}</dd>
        </div>
      </dl>

      {state.kind !== "error" || !state.signIn ? (
        <form className="grid gap-2" onSubmit={saveDisplayName}>
          <label className="grid gap-1 text-sm">
            Edit display name
            <input
              className="input input-bordered"
              name="displayName"
              type="text"
              autoComplete="nickname"
              required
              maxLength={200}
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
            />
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <button className="btn-reader" type="submit" disabled={saving}>
              {saving ? "Saving…" : "Save display name"}
            </button>
            <span className="text-xs opacity-70">1–200 characters.</span>
          </div>
        </form>
      ) : null}

      {notice ? (
        <p
          role={notice.tone === "error" ? "alert" : "status"}
          className={`registry-message m-0${notice.tone === "error" ? " registry-error" : " registry-message-success"}`}
        >
          {notice.message}
        </p>
      ) : null}
    </AccountSection>
  );
}
