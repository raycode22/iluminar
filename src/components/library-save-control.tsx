"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  describeLibraryFailure,
  fetchLibrary,
  isSaved,
  mutateLibrary,
  type LibraryEntry,
} from "@/app/account/library-api";

type SaveState =
  | { status: "checking" }
  | { status: "ready"; saved: boolean }
  | { status: "unavailable"; message: string; signIn: boolean };

/**
 * Compact save toggle for a reader record. It reads the stored library before
 * claiming a state, updates optimistically, and reverts on any failure.
 */
export function LibrarySaveControl({
  kind,
  id,
  signedIn,
  signInNext,
}: {
  kind: "article" | "story";
  id: string;
  signedIn: boolean;
  signInNext: string;
}) {
  const [state, setState] = useState<SaveState>({ status: "checking" });
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<{
    tone: "success" | "error";
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!signedIn) return;
    const controller = new AbortController();
    void (async () => {
      const result = await fetchLibrary(controller.signal).catch(() => null);
      if (!result || controller.signal.aborted) return;
      if (result.ok) {
        setState({ status: "ready", saved: isSaved(result.data, kind, id) });
        return;
      }
      const failure = describeLibraryFailure(
        result.status,
        result.failure,
        "read",
      );
      setState({
        status: "unavailable",
        message: failure.message,
        signIn: failure.signIn,
      });
    })();
    return () => controller.abort();
  }, [signedIn, kind, id]);

  if (!signedIn) {
    return (
      <Link
        className="library-save library-save-link"
        href={`/login?next=${encodeURIComponent(signInNext)}`}
      >
        Sign in to save
      </Link>
    );
  }

  const entry: LibraryEntry =
    kind === "article"
      ? { kind: "articles", contentItemId: id }
      : { kind: "stories", storyClusterId: id };

  async function toggle() {
    if (state.status !== "ready" || pending) return;
    const nextSaved = !state.saved;
    setPending(true);
    setNotice(null);
    setState({ status: "ready", saved: nextSaved });
    const result = await mutateLibrary(entry, nextSaved ? "POST" : "DELETE");
    if (result.ok) {
      setNotice({
        tone: "success",
        message: nextSaved
          ? "Saved to your library."
          : "Removed from your library.",
      });
    } else {
      setState({ status: "ready", saved: !nextSaved });
      const failure = describeLibraryFailure(
        result.status,
        result.failure,
        "save",
      );
      setNotice({ tone: "error", message: failure.message });
    }
    setPending(false);
  }

  return (
    <div className="library-save-control">
      {state.status === "checking" ? (
        <button type="button" className="library-save" disabled>
          Checking…
        </button>
      ) : state.status === "unavailable" ? (
        <span className="library-save-note" role="status" title={state.message}>
          {state.signIn ? (
            <Link
              className="library-save library-save-link"
              href={`/login?next=${encodeURIComponent(signInNext)}`}
            >
              Sign in to save
            </Link>
          ) : (
            "Save unavailable"
          )}
        </span>
      ) : (
        <button
          type="button"
          className={`library-save${state.saved ? " library-save-active" : ""}`}
          aria-pressed={state.saved}
          aria-label={kind === "article" ? "Save article" : "Save story"}
          disabled={pending}
          onClick={() => void toggle()}
        >
          {state.saved ? "Saved" : "Save"}
        </button>
      )}
      {notice ? (
        <span
          role={notice.tone === "error" ? "alert" : "status"}
          className={`library-save-notice${notice.tone === "error" ? " library-save-error" : ""}`}
        >
          {notice.message}
        </span>
      ) : null}
    </div>
  );
}
