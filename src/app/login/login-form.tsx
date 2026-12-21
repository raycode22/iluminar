"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";

export function LoginForm({ nextPath }: { nextPath: string }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      if (!response.ok) {
        // Generic messages only: never echo the submitted email or password.
        setError(
          response.status === 401
            ? "The email or password is incorrect."
            : response.status === 429
              ? "Too many attempts. Wait a few minutes and try again."
              : response.status === 403
                ? "This sign-in request was rejected. Reload the page and try again."
                : "Sign-in is temporarily unavailable. Try again.",
        );
        return;
      }
      router.push(nextPath);
      router.refresh();
    } catch {
      setError(
        "Sign-in failed because the request could not be completed. Try again.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      className="grid gap-3 rounded-2xl border border-base-300 bg-base-100 p-5"
      onSubmit={onSubmit}
      aria-describedby={error ? "login-error" : undefined}
    >
      <label className="grid gap-1 text-sm">
        Email
        <input
          className="input input-bordered"
          type="email"
          name="email"
          autoComplete="username"
          required
          maxLength={320}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </label>
      <label className="grid gap-1 text-sm">
        Password
        <input
          className="input input-bordered"
          type="password"
          name="password"
          autoComplete="current-password"
          required
          maxLength={1024}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      </label>
      {error ? (
        <p id="login-error" role="alert" className="registry-message m-0">
          {error}
        </p>
      ) : null}
      <button className="btn-reader" type="submit" disabled={pending}>
        {pending ? "Signing in…" : "Sign in"}
      </button>
      <noscript>
        <p className="method-note">
          JavaScript is required to submit this form to the Iluminar sign-in
          service. No credentials are stored in this page.
        </p>
      </noscript>
    </form>
  );
}
