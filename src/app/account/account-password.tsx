"use client";

import { useId, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { isUnavailableFailure, readApiFailure } from "@/app/_lib/api-errors";
import { AccountSection } from "./account-section";

type Notice = {
  tone: "success" | "error";
  message: string;
  signIn?: boolean;
};

export function AccountPassword() {
  const fieldId = useId();
  const hintId = `${fieldId}-hint`;
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice(null);
    if (!currentPassword || !newPassword || !confirmation) {
      setNotice({
        tone: "error",
        message: "Complete all three password fields.",
      });
      return;
    }
    if (newPassword.length < 12) {
      setNotice({
        tone: "error",
        message: "Use at least 12 characters for the new password.",
      });
      return;
    }
    if (newPassword !== confirmation) {
      setNotice({ tone: "error", message: "The new passwords do not match." });
      return;
    }
    if (newPassword === currentPassword) {
      setNotice({
        tone: "error",
        message: "Choose a new password that differs from the current one.",
      });
      return;
    }
    setPending(true);
    try {
      const response = await fetch("/api/account/password", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      if (response.ok) {
        // Write-only fields are cleared and never rendered back.
        setCurrentPassword("");
        setNewPassword("");
        setConfirmation("");
        setNotice({
          tone: "success",
          message: "Password updated. Other sessions were signed out.",
        });
        return;
      }
      const failure = await readApiFailure(response);
      if (failure.status === 401) {
        setNotice({
          tone: "error",
          message: "Your session has ended. Sign in again to change it.",
          signIn: true,
        });
        return;
      }
      if (failure.status === 403) {
        setNotice({
          tone: "error",
          message: "This account is not allowed to change its password.",
        });
        return;
      }
      if (failure.status === 400) {
        setNotice({
          tone: "error",
          message:
            "The password change was rejected. Check the current password and the new password requirements.",
        });
        return;
      }
      if (failure.status === 429) {
        setNotice({
          tone: "error",
          message: "Too many attempts. Wait a few minutes and try again.",
        });
        return;
      }
      setNotice({
        tone: "error",
        message: isUnavailableFailure(failure)
          ? "The account service is not available in this deployment yet."
          : "The password could not be changed. Try again.",
      });
    } catch {
      setNotice({
        tone: "error",
        message: "The password could not be changed. Try again.",
      });
    } finally {
      setPending(false);
    }
  }

  return (
    <AccountSection
      id="account-password-heading"
      title="Password"
      description="Changing your password revokes every other session for this account."
    >
      <form
        className="grid gap-3"
        onSubmit={onSubmit}
        aria-describedby={hintId}
      >
        <label className="grid gap-1 text-sm">
          Current password
          <input
            className="input input-bordered"
            name="currentPassword"
            type="password"
            autoComplete="current-password"
            required
            maxLength={1024}
            spellCheck={false}
            autoCapitalize="none"
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
          />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-sm">
            New password
            <input
              className="input input-bordered"
              name="newPassword"
              type="password"
              autoComplete="new-password"
              required
              minLength={12}
              maxLength={1024}
              spellCheck={false}
              autoCapitalize="none"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
            />
          </label>
          <label className="grid gap-1 text-sm">
            Confirm new password
            <input
              className="input input-bordered"
              name="confirmPassword"
              type="password"
              autoComplete="new-password"
              required
              minLength={12}
              maxLength={1024}
              spellCheck={false}
              autoCapitalize="none"
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
            />
          </label>
        </div>
        <p id={hintId} className="m-0 text-xs opacity-70">
          At least 12 characters. Other sessions are signed out after the
          change; this one stays signed in. Passwords are never displayed back.
        </p>
        <button
          className="btn-reader justify-self-start"
          type="submit"
          disabled={pending}
        >
          {pending ? "Updating…" : "Update password"}
        </button>
      </form>

      {notice ? (
        <p
          role={notice.tone === "error" ? "alert" : "status"}
          className={`registry-message m-0${notice.tone === "error" ? " registry-error" : " registry-message-success"}`}
        >
          {notice.message}{" "}
          {notice.signIn ? (
            <Link className="link" href="/login?next=%2Faccount">
              Sign in
            </Link>
          ) : null}
        </p>
      ) : null}
    </AccountSection>
  );
}
