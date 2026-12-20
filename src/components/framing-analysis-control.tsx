"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function FramingAnalysisControl({
  articleId,
  hasAssessment,
  disabledReason,
}: {
  articleId: string;
  hasAssessment: boolean;
  disabledReason?: string;
}) {
  const router = useRouter();
  const [state, setState] = useState<
    | { kind: "idle" }
    | { kind: "running" }
    | { kind: "error"; message: string }
    | { kind: "done" }
  >({ kind: "idle" });

  async function run() {
    setState({ kind: "running" });
    try {
      const response = await fetch(
        `/api/articles/${articleId}/framing-analysis`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ force: hasAssessment }),
        },
      );
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const message =
          body &&
          typeof body === "object" &&
          "error" in body &&
          body.error &&
          typeof body.error === "object" &&
          "message" in body.error &&
          typeof body.error.message === "string"
            ? body.error.message
            : "The framing analysis could not be produced.";
        setState({ kind: "error", message });
        return;
      }
      setState({ kind: "done" });
      router.refresh();
    } catch {
      setState({
        kind: "error",
        message: "The framing analysis request failed.",
      });
    }
  }

  return (
    <div className="framing-control">
      <button
        type="button"
        className="btn-reader"
        onClick={() => void run()}
        disabled={state.kind === "running" || disabledReason !== undefined}
      >
        {state.kind === "running"
          ? "Analyzing…"
          : hasAssessment
            ? "Re-run framing analysis"
            : "Run framing analysis"}
      </button>
      {disabledReason ? <p className="method-note">{disabledReason}</p> : null}
      {state.kind === "error" ? (
        <p className="registry-message registry-error" role="alert">
          {state.message}
        </p>
      ) : null}
      {state.kind === "done" ? (
        <p className="registry-message" role="status">
          Assessment stored. The page is refreshing.
        </p>
      ) : null}
      <p className="method-note">
        Uses the configured Gemma model with the headline and permitted excerpt
        only. Requires an authorized editor session.
      </p>
    </div>
  );
}
