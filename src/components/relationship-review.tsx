"use client";

import { useCallback, useEffect, useState } from "react";
import { z } from "zod";

const rowSchema = z.object({
  id: z.string().uuid(),
  subjectEntityId: z.string().uuid(),
  relatedEntityId: z.string().uuid(),
  subjectName: z.string(),
  relatedName: z.string().nullable(),
  relationshipType: z.string(),
  status: z.string(),
  evidenceReferences: z.array(z.record(z.string(), z.unknown())),
  rationale: z.string().nullable(),
  validFrom: z.string().nullable(),
  validTo: z.string().nullable(),
  reviewStatus: z.string(),
});
const responseSchema = z.object({
  data: z.array(rowSchema),
  pagination: z.object({
    page: z.number(),
    total: z.number(),
    totalPages: z.number(),
  }),
});

export function RelationshipReview() {
  const [state, setState] = useState<
    | { kind: "loading" }
    | { kind: "error"; message: string }
    | { kind: "ready"; rows: z.infer<typeof rowSchema>[] }
  >({ kind: "loading" });
  const [selected, setSelected] = useState<string | null>(null);
  const [decision, setDecision] = useState<"verify" | "reject" | "dispute">(
    "verify",
  );
  const [rationale, setRationale] = useState("");
  const [evidenceUrl, setEvidenceUrl] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const response = await fetch("/api/relationships?pageSize=100");
    const body: unknown = await response.json();
    if (response.status === 401 || response.status === 403) {
      throw new Error(
        "Sign in with an authorized account to review relationships.",
      );
    }
    if (!response.ok) throw new Error("Relationships could not be loaded.");
    return responseSchema.parse(body).data;
  }, []);

  useEffect(() => {
    load()
      .then((rows) => setState({ kind: "ready", rows }))
      .catch((error: unknown) =>
        setState({
          kind: "error",
          message:
            error instanceof Error
              ? error.message
              : "Relationships could not be loaded.",
        }),
      );
  }, [load]);

  async function submit() {
    if (!selected) return;
    setMessage("");
    setError("");
    try {
      const response = await fetch(`/api/relationships/${selected}/review`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          decision,
          rationale,
          evidenceReferences: [
            { sourceUrl: evidenceUrl, note: "Operator-supplied evidence" },
          ],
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
            : "The review was not accepted.",
        );
      }
      setMessage("Review recorded. Prior status and evidence are preserved.");
      setRationale("");
      setState({ kind: "ready", rows: await load() });
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "The review was not accepted.",
      );
    }
  }

  if (state.kind === "loading")
    return <p role="status">Loading relationships…</p>;
  if (state.kind === "error")
    return (
      <p className="registry-message registry-error" role="alert">
        {state.message}
      </p>
    );

  return (
    <div className="source-directory">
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
      <div
        className="table-scroll-region"
        role="region"
        aria-label="Entity relationships"
        tabIndex={0}
      >
        <table className="table table-zebra data-table">
          <thead>
            <tr>
              <th scope="col">Entities</th>
              <th scope="col">Relationship</th>
              <th scope="col">Evidence</th>
              <th scope="col">Review</th>
            </tr>
          </thead>
          <tbody>
            {state.rows.map((row) => (
              <tr key={row.id}>
                <th scope="row">
                  {row.subjectName} → {row.relatedName ?? row.relatedEntityId}
                </th>
                <td>
                  {row.relationshipType.replaceAll("_", " ")}
                  <span className="table-secondary">
                    {row.status} · review {row.reviewStatus}
                  </span>
                  <span className="table-secondary">
                    {row.validFrom?.slice(0, 10) ?? "unknown"} –{" "}
                    {row.validTo?.slice(0, 10) ?? "present"}
                  </span>
                </td>
                <td>
                  {row.evidenceReferences.length} reference(s)
                  <span className="table-secondary">
                    {row.rationale ?? "No rationale recorded"}
                  </span>
                </td>
                <td>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => setSelected(row.id)}
                  >
                    {selected === row.id ? "Selected" : "Review"}
                  </button>
                </td>
              </tr>
            ))}
            {state.rows.length === 0 ? (
              <tr>
                <td colSpan={4}>No relationships are recorded.</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      {selected ? (
        <form
          className="filter-grid"
          aria-label="Relationship review form"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <label>
            Decision
            <select
              className="select select-bordered"
              value={decision}
              onChange={(event) =>
                setDecision(event.target.value as typeof decision)
              }
            >
              <option value="verify">Verify</option>
              <option value="reject">Reject</option>
              <option value="dispute">Dispute</option>
            </select>
          </label>
          <label>
            Rationale (required)
            <textarea
              className="textarea textarea-bordered"
              value={rationale}
              minLength={10}
              onChange={(event) => setRationale(event.target.value)}
            />
          </label>
          <label>
            Evidence URL
            <input
              className="input input-bordered"
              value={evidenceUrl}
              onChange={(event) => setEvidenceUrl(event.target.value)}
              placeholder="https://"
            />
          </label>
          <button
            type="submit"
            className="btn btn-primary btn-sm"
            disabled={
              rationale.trim().length < 10 || !/^https?:\/\//.test(evidenceUrl)
            }
          >
            Record review
          </button>
        </form>
      ) : null}
    </div>
  );
}
