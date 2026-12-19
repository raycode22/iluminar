"use client";

import { useState } from "react";
import { z } from "zod";

export function RelevanceReviewControls({
  articleId,
  currentClassification,
}: {
  articleId: string;
  currentClassification: string | null;
}) {
  const [decision, setDecision] = useState<
    "confirmed" | "not_relevant" | "retain"
  >("confirmed");
  const [rationale, setRationale] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [note, setNote] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function submit() {
    setSubmitting(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(
        `/api/articles/${articleId}/relevance-review`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            decision,
            rationale,
            evidenceReferences: [{ sourceUrl, note }],
          }),
        },
      );
      const body: unknown = await response.json();
      if (!response.ok) {
        const parsed = z
          .object({ error: z.object({ message: z.string() }) })
          .safeParse(body);
        throw new Error(
          parsed.success
            ? parsed.data.error.message
            : "The review was not accepted.",
        );
      }
      setMessage("Review recorded. Reload to see the updated classification.");
      setRationale("");
      setNote("");
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "The review was not accepted.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form
      className="filter-grid"
      aria-label="Philippine relevance review"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <p className="method-note">
        Current classification: {currentClassification ?? "not assessed"}. Only
        confirmed records enter definitive analytics. Decisions are immutable
        and audited; prior classifications are preserved.
      </p>
      <label>
        Decision
        <select
          className="select select-bordered"
          value={decision}
          onChange={(event) =>
            setDecision(event.target.value as typeof decision)
          }
        >
          <option value="confirmed">Confirm Philippine relevance</option>
          <option value="not_relevant">Reject as not relevant</option>
          <option value="retain">Retain for further review</option>
        </select>
      </label>
      <label>
        Rationale (required, at least 10 characters)
        <textarea
          className="textarea textarea-bordered"
          value={rationale}
          minLength={10}
          maxLength={3000}
          onChange={(event) => setRationale(event.target.value)}
        />
      </label>
      <label>
        Evidence URL
        <input
          className="input input-bordered"
          value={sourceUrl}
          onChange={(event) => setSourceUrl(event.target.value)}
          placeholder="https://"
        />
      </label>
      <label>
        Evidence note
        <input
          className="input input-bordered"
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </label>
      <button
        type="submit"
        className="btn btn-primary btn-sm"
        disabled={
          submitting ||
          rationale.trim().length < 10 ||
          !/^https?:\/\//.test(sourceUrl) ||
          note.trim().length === 0
        }
      >
        {submitting ? "Recording…" : "Record review"}
      </button>
      {message ? (
        <p className="registry-message" role="status">
          {message}
        </p>
      ) : null}
      {error ? (
        <p className="registry-message registry-error" role="alert">
          {error}
        </p>
      ) : null}
    </form>
  );
}
