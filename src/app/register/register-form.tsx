"use client";

import { useId, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { isUnavailableFailure, readApiFailure } from "@/app/_lib/api-errors";

const ACCEPTED_MESSAGE =
  "If registration is available, your account request was accepted";

function refusalMessage(
  status: number,
  code: string | null,
  message: string | null,
) {
  if (status === 403) {
    // Policy refusals are shown as the API wrote them. Nothing here depends on
    // whether the email exists.
    if (message) return message;
    if (code === "REGISTRATION_INVITE_ONLY") {
      return "Registration is invite only.";
    }
    if (code === "REGISTRATION_CLOSED") return "Registration is closed.";
    return "Registration is not available.";
  }
  if (status === 400) {
    return "The request was not valid. Check the fields and try again.";
  }
  if (status === 429) {
    return "Too many attempts. Wait a few minutes and try again.";
  }
  return "The account request could not be submitted. Try again.";
}

export function RegisterForm() {
  const formId = useId();
  const errorId = `${formId}-error`;
  const passwordHintId = `${formId}-password-hint`;
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [accepted, setAccepted] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (password.length < 12) {
      setError("Use at least 12 characters for the password.");
      return;
    }
    if (password !== confirmPassword) {
      setError("The passwords do not match.");
      return;
    }
    setPending(true);
    try {
      const response = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          displayName: displayName.trim(),
          password,
        }),
      });
      if (response.status === 202) {
        setPassword("");
        setConfirmPassword("");
        setAccepted(true);
        return;
      }
      const failure = await readApiFailure(response);
      if (isUnavailableFailure(failure)) {
        setError("Registration is not available in this deployment.");
        return;
      }
      setError(refusalMessage(failure.status, failure.code, failure.message));
    } catch {
      setError(
        "The account request failed because the service could not be reached. Try again.",
      );
    } finally {
      setPending(false);
    }
  }

  if (accepted) {
    return (
      <section
        className="registry-message registry-message-success grid gap-2"
        aria-live="polite"
      >
        <p className="m-0 font-semibold">{ACCEPTED_MESSAGE}</p>
        <p className="m-0 text-sm">
          A request does not sign you in. If an account is created, you will be
          able to sign in with the email and password you chose.
        </p>
        <p className="m-0 text-sm">
          <Link className="link" href="/login">
            Go to sign in
          </Link>
        </p>
      </section>
    );
  }

  return (
    <form
      className="grid gap-4 rounded-2xl border border-base-300 bg-base-100 p-5"
      onSubmit={onSubmit}
      aria-describedby={error ? errorId : undefined}
    >
      <label className="grid gap-1 text-sm">
        Display name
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
      <label className="grid gap-1 text-sm">
        Email
        <input
          className="input input-bordered"
          name="email"
          type="email"
          autoComplete="email"
          required
          maxLength={320}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </label>
      <div className="grid gap-1">
        <label className="grid gap-1 text-sm">
          Password
          <input
            className="input input-bordered"
            name="password"
            type="password"
            autoComplete="new-password"
            required
            minLength={12}
            maxLength={1024}
            spellCheck={false}
            autoCapitalize="none"
            aria-describedby={passwordHintId}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        <span id={passwordHintId} className="text-xs opacity-70">
          At least 12 characters. The password is never displayed back.
        </span>
      </div>
      <label className="grid gap-1 text-sm">
        Confirm password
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
          value={confirmPassword}
          onChange={(event) => setConfirmPassword(event.target.value)}
        />
      </label>
      {error ? (
        <p
          id={errorId}
          role="alert"
          className="registry-message registry-error m-0"
        >
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn-reader" type="submit" disabled={pending}>
          {pending ? "Submitting…" : "Request account"}
        </button>
        <span className="text-xs opacity-70">
          No account is created until the request is accepted.
        </span>
      </div>
      <noscript>
        <p className="m-0 text-sm opacity-70">
          JavaScript is required to submit this form. No credentials are stored
          in this page.
        </p>
      </noscript>
    </form>
  );
}
