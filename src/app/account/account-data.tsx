"use client";

import { useId, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { isUnavailableFailure, readApiFailure } from "@/app/_lib/api-errors";
import { AccountSection } from "./account-section";

const DELETE_PHRASE = "delete my account";

type Notice = {
  tone: "success" | "error";
  message: string;
  signIn?: boolean;
};

type Step = "closed" | "confirm" | "deleted";

function exportNoticeFor(
  status: number,
  code: string | null,
  message: string | null,
): Notice {
  if (status === 401) {
    return {
      tone: "error",
      message: "Your session has ended. Sign in again to export your data.",
      signIn: true,
    };
  }
  if (status === 429) {
    return {
      tone: "error",
      message: "Too many export requests. Wait a few minutes and try again.",
    };
  }
  if (status === 403) {
    return {
      tone: "error",
      message: "This account is not allowed to export data.",
    };
  }
  if (status === 404 || status === 405 || status === 501) {
    return {
      tone: "error",
      message: "The export service is not available in this deployment yet.",
    };
  }
  return {
    tone: "error",
    message:
      message ??
      `The export could not be prepared${code ? ` (${code})` : ""}. Try again.`,
  };
}

export function AccountData() {
  const fieldId = useId();
  const phraseHintId = `${fieldId}-phrase-hint`;
  const passwordHintId = `${fieldId}-password-hint`;
  const retainedHintId = `${fieldId}-retained-hint`;
  const [exporting, setExporting] = useState(false);
  const [exportNotice, setExportNotice] = useState<Notice | null>(null);
  const [step, setStep] = useState<Step>("closed");
  const [phrase, setPhrase] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [deleteNotice, setDeleteNotice] = useState<Notice | null>(null);

  async function downloadExport() {
    setExportNotice(null);
    setExporting(true);
    try {
      const response = await fetch("/api/account/export", {
        headers: { accept: "application/json" },
        cache: "no-store",
      });
      if (!response.ok) {
        const failure = await readApiFailure(response);
        setExportNotice(
          exportNoticeFor(failure.status, failure.code, failure.message),
        );
        return;
      }
      const blob = await response.blob();
      const disposition = response.headers.get("content-disposition") ?? "";
      const filename =
        /filename="([^"]+)"/.exec(disposition)?.[1] ??
        "iluminar-account-export.json";
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = filename;
      anchor.rel = "noopener";
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      // Revoking immediately can cancel the download in some browsers.
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      setExportNotice({
        tone: "success",
        message: `Export downloaded as ${filename}. It contains only the stored sample returned by the API; capped lists are labeled as truncated.`,
      });
    } catch {
      setExportNotice({
        tone: "error",
        message: "The export could not be downloaded. Try again.",
      });
    } finally {
      setExporting(false);
    }
  }

  function resetDeletion() {
    setStep("closed");
    setPhrase("");
    setPassword("");
    setDeleteNotice(null);
  }

  async function submitDeletion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setDeleteNotice(null);
    if (phrase !== DELETE_PHRASE) {
      setDeleteNotice({
        tone: "error",
        message: `Type “${DELETE_PHRASE}” exactly to confirm.`,
      });
      return;
    }
    if (!password) {
      setDeleteNotice({
        tone: "error",
        message: "Enter your current password.",
      });
      return;
    }
    setSubmitting(true);
    try {
      const response = await fetch("/api/account/delete", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify({
          currentPassword: password,
          confirm: phrase,
        }),
      });
      // The password is write-only: it is cleared whatever the outcome.
      setPassword("");
      if (response.ok) {
        setPhrase("");
        setStep("deleted");
        setDeleteNotice({
          tone: "success",
          message:
            "Your account was deactivated and anonymized, and every session was signed out. Audit events, disputes, and editorial assessments were retained.",
        });
        return;
      }
      const failure = await readApiFailure(response);
      if (failure.status === 401) {
        setDeleteNotice({
          tone: "error",
          message: "Your session has ended. Sign in again to continue.",
          signIn: true,
        });
        return;
      }
      if (failure.status === 429) {
        setDeleteNotice({
          tone: "error",
          message: "Too many attempts. Wait a few minutes and try again.",
        });
        return;
      }
      if (failure.status === 409 && failure.code === "LAST_ADMINISTRATOR") {
        setDeleteNotice({
          tone: "error",
          message:
            "This is the last active administrator account, so it cannot be deleted. Nothing was changed. Create or promote another administrator first.",
        });
        return;
      }
      if (failure.status === 400) {
        setDeleteNotice({
          tone: "error",
          message:
            failure.code === "INVALID_CURRENT_PASSWORD"
              ? "The password did not match. Nothing was deleted."
              : "The request was rejected. Check the confirmation phrase and the password, then try again.",
        });
        return;
      }
      if (isUnavailableFailure(failure)) {
        setDeleteNotice({
          tone: "error",
          message:
            "Account deletion is not available in this deployment yet. Nothing was changed.",
        });
        return;
      }
      setDeleteNotice({
        tone: "error",
        message: "The account could not be deleted. Nothing was changed.",
      });
    } catch {
      setDeleteNotice({
        tone: "error",
        message: "The account could not be deleted. Nothing was changed.",
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AccountSection
      id="account-data-heading"
      title="Your data"
      description="These controls act only on the signed-in account. No request field can select another account."
    >
      <div className="grid gap-2 rounded-xl border border-base-300 p-3">
        <h3 className="m-0 text-sm font-semibold">Export your data</h3>
        <p className="m-0 text-sm opacity-70">
          Downloads a JSON file with your profile, sessions, saved library,
          followed sources, submitted disputes, and audit references. Each
          category is capped and says so when truncated.
        </p>
        <button
          className="btn-reader justify-self-start"
          type="button"
          onClick={downloadExport}
          disabled={exporting}
        >
          {exporting ? "Preparing export…" : "Download JSON export"}
        </button>
        {exportNotice ? <NoticeLine notice={exportNotice} /> : null}
      </div>

      <div className="grid gap-2 rounded-xl border border-error/50 p-3">
        <h3 className="m-0 text-sm font-semibold">Delete your account</h3>
        <p className="m-0 text-sm" id={retainedHintId}>
          Deletion is destructive. Your account is deactivated and anonymized:
          the email is replaced, the display name becomes “Deleted account”, and
          the password becomes unusable. Your saved library and followed sources
          are deleted, and every session is signed out. Audit events, disputes,
          and editorial assessments are retained because governance requires
          preserving that history.
        </p>

        {step === "closed" ? (
          <button
            className="btn btn-error btn-sm justify-self-start"
            type="button"
            onClick={() => setStep("confirm")}
            aria-describedby={retainedHintId}
          >
            Delete my account…
          </button>
        ) : null}

        {step === "confirm" ? (
          <form className="grid gap-3" onSubmit={submitDeletion}>
            <p className="m-0 text-sm font-semibold">
              This cannot be undone. Confirm both fields to continue.
            </p>
            <label className="grid gap-1 text-sm">
              Type{" "}
              <code className="rounded bg-base-200 px-1">{DELETE_PHRASE}</code>{" "}
              to confirm
              <input
                className="input input-bordered"
                name="confirm"
                type="text"
                autoComplete="off"
                spellCheck={false}
                autoCapitalize="none"
                maxLength={40}
                aria-describedby={phraseHintId}
                value={phrase}
                onChange={(event) => setPhrase(event.target.value)}
              />
            </label>
            <span id={phraseHintId} className="text-xs opacity-70">
              The phrase must match exactly, in lowercase.
            </span>
            <label className="grid gap-1 text-sm">
              Current password
              <input
                className="input input-bordered"
                name="currentPassword"
                type="password"
                autoComplete="current-password"
                spellCheck={false}
                maxLength={1024}
                aria-describedby={passwordHintId}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </label>
            <span id={passwordHintId} className="text-xs opacity-70">
              The password is sent once to verify the request and is never
              displayed back.
            </span>
            <div className="flex flex-wrap gap-2">
              <button
                className="btn btn-error btn-sm"
                type="submit"
                disabled={
                  submitting || phrase !== DELETE_PHRASE || password === ""
                }
              >
                {submitting ? "Deleting…" : "Delete account"}
              </button>
              <button
                className="btn btn-ghost btn-sm"
                type="button"
                onClick={resetDeletion}
                disabled={submitting}
              >
                Cancel
              </button>
            </div>
          </form>
        ) : null}

        {step === "deleted" ? (
          <div className="grid gap-2">
            <p className="m-0 text-sm font-semibold">
              This account is no longer active.
            </p>
            <Link className="quiet-link justify-self-start" href="/">
              Return to Iluminar
            </Link>
          </div>
        ) : null}

        {deleteNotice ? <NoticeLine notice={deleteNotice} /> : null}
      </div>
    </AccountSection>
  );
}

function NoticeLine({ notice }: { notice: Notice }) {
  return (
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
  );
}
