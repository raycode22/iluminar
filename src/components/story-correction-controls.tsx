"use client";

import { useState } from "react";
import { z } from "zod";

const actions = [
  ["include", "Include an article"],
  ["exclude", "Remove an article"],
  ["merge", "Merge into another story"],
  ["split", "Split an article into a new story"],
  ["retitle", "Retitle this story"],
] as const;

export function StoryCorrectionControls({
  storyId,
  items,
}: {
  storyId: string;
  items: Array<{ id: string; title: string }>;
}) {
  const [action, setAction] = useState<(typeof actions)[number][0]>("exclude");
  const [contentItemId, setContentItemId] = useState(items[0]?.id ?? "");
  const [targetStoryId, setTargetStoryId] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [rationale, setRationale] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function submit() {
    setSubmitting(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(`/api/stories/${storyId}/correction`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action,
          rationale,
          contentItemId: ["include", "exclude", "split"].includes(action)
            ? contentItemId
            : undefined,
          targetStoryId: action === "merge" ? targetStoryId : undefined,
          newTitle: action === "retitle" ? newTitle : undefined,
        }),
      });
      const body: unknown = await response.json();
      if (!response.ok) {
        const parsed = z
          .object({ error: z.object({ message: z.string() }) })
          .safeParse(body);
        throw new Error(
          parsed.success
            ? parsed.data.error.message
            : "The correction was not accepted.",
        );
      }
      setMessage("Correction recorded. Reload to see the updated grouping.");
      setRationale("");
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "The correction was not accepted.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form
      className="filter-grid"
      aria-label="Story correction form"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <label>
        Action
        <select
          className="select select-bordered"
          value={action}
          onChange={(event) =>
            setAction(event.target.value as (typeof actions)[number][0])
          }
        >
          {actions.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>

      {["include", "exclude", "split"].includes(action) ? (
        <label>
          Article
          <select
            className="select select-bordered"
            value={contentItemId}
            onChange={(event) => setContentItemId(event.target.value)}
          >
            {items.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      {action === "merge" ? (
        <label>
          Target story ID
          <input
            className="input input-bordered"
            value={targetStoryId}
            onChange={(event) => setTargetStoryId(event.target.value)}
            placeholder="UUID"
          />
        </label>
      ) : null}

      {action === "retitle" ? (
        <label>
          New title
          <input
            className="input input-bordered"
            value={newTitle}
            onChange={(event) => setNewTitle(event.target.value)}
          />
        </label>
      ) : null}

      <label>
        Rationale (required)
        <textarea
          className="textarea textarea-bordered"
          value={rationale}
          minLength={10}
          maxLength={3000}
          onChange={(event) => setRationale(event.target.value)}
          placeholder="Why this grouping is incorrect, with a verifiable basis"
        />
      </label>

      <button
        type="submit"
        className="btn btn-primary btn-sm"
        disabled={submitting || rationale.trim().length < 10}
      >
        {submitting ? "Recording…" : "Record correction"}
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
