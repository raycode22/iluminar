"use client";

import { useCallback, useEffect, useState } from "react";
import { z } from "zod";

const fields = [
  "publisher_identity",
  "canonical_domain",
  "official_website",
  "feed_endpoint",
  "geographic_coverage",
  "language",
  "platform",
  "source_type",
  "parent_organization",
  "ownership_evidence",
  "public_documentation_url",
] as const;

const historySchema = z.object({
  id: z.string().uuid(),
  field: z.string(),
  decision: z.string(),
  valueStatus: z.string(),
  provenance: z.string(),
  rationale: z.string(),
  reviewerLabel: z.string(),
  verifiedAt: z.string(),
});
const responseSchema = z.object({
  data: z.object({
    current: z.record(z.string(), z.unknown()),
    history: z.array(historySchema),
    provenance: z.record(z.string(), z.string()),
  }),
});

export function SourceMetadataVerification({
  endpointId,
}: {
  endpointId: string;
}) {
  const [data, setData] = useState<
    z.infer<typeof responseSchema>["data"] | null
  >(null);
  const [field, setField] =
    useState<(typeof fields)[number]>("canonical_domain");
  const [decision, setDecision] = useState<
    "verified" | "corrected" | "disputed" | "unknown"
  >("verified");
  const [value, setValue] = useState("");
  const [provenance, setProvenance] = useState("human_verified");
  const [rationale, setRationale] = useState("");
  const [evidenceUrl, setEvidenceUrl] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    const response = await fetch(`/api/sources/${endpointId}/metadata`);
    const body: unknown = await response.json();
    if (response.status === 401 || response.status === 403) {
      throw new Error(
        "Sign in with a source-management role to verify metadata.",
      );
    }
    if (!response.ok) throw new Error("Source metadata could not be loaded.");
    return responseSchema.parse(body).data;
  }, [endpointId]);

  useEffect(() => {
    load()
      .then(setData)
      .catch((loadError: unknown) =>
        setError(
          loadError instanceof Error
            ? loadError.message
            : "Source metadata could not be loaded.",
        ),
      );
  }, [load]);

  async function submit() {
    setError("");
    setMessage("");
    try {
      const response = await fetch(`/api/sources/${endpointId}/metadata`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          field,
          decision,
          value:
            decision === "unknown"
              ? null
              : field === "geographic_coverage"
                ? value
                    .split(",")
                    .map((entry) => entry.trim())
                    .filter(Boolean)
                : value || undefined,
          provenance,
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
            : "The verification was not accepted.",
        );
      }
      setMessage("Verification recorded. Previous values remain in history.");
      setData(await load());
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "The verification was not accepted.",
      );
    }
  }

  return (
    <section
      className="analysis-panel card bg-base-100"
      aria-label="Source metadata verification"
    >
      <div className="card-body">
        <h3>Metadata verification</h3>
        <p className="table-secondary">
          Current values and provenance are shown below. Decisions are
          append-only; unknown values remain explicitly unknown.
        </p>
        {data ? (
          <dl className="coverage-count-list">
            {fields.map((name) => (
              <div key={name}>
                <dt>{name.replaceAll("_", " ")}</dt>
                <dd>
                  {Array.isArray(data.current[name])
                    ? data.current[name].join(", ") || "Unknown"
                    : String(data.current[name] ?? "Unknown")}
                  <span className="table-secondary">
                    provenance: {data.provenance[name] ?? "unknown"}
                  </span>
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <p role="status">Loading metadata…</p>
        )}
        <form
          className="filter-grid"
          aria-label="Metadata verification form"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <label>
            Field
            <select
              className="select select-bordered"
              value={field}
              onChange={(event) => setField(event.target.value as typeof field)}
            >
              {fields.map((name) => (
                <option key={name} value={name}>
                  {name.replaceAll("_", " ")}
                </option>
              ))}
            </select>
          </label>
          <label>
            Decision
            <select
              className="select select-bordered"
              value={decision}
              onChange={(event) =>
                setDecision(event.target.value as typeof decision)
              }
            >
              <option value="verified">Verify current value</option>
              <option value="corrected">Correct value</option>
              <option value="disputed">Dispute value</option>
              <option value="unknown">Leave unknown</option>
            </select>
          </label>
          <label>
            New value (for a correction)
            <input
              className="input input-bordered"
              value={value}
              onChange={(event) => setValue(event.target.value)}
            />
          </label>
          <label>
            Provenance
            <select
              className="select select-bordered"
              value={provenance}
              onChange={(event) => setProvenance(event.target.value)}
            >
              <option value="human_verified">Human verified</option>
              <option value="publisher_provided">Publisher provided</option>
              <option value="public_documentation">Public documentation</option>
              <option value="system_derived">System derived</option>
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
            Record verification
          </button>
        </form>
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
        <h4>Verification history</h4>
        {data && data.history.length > 0 ? (
          <ul className="story-list">
            {data.history.map((entry) => (
              <li key={entry.id}>
                <strong>{entry.field.replaceAll("_", " ")}</strong> ·{" "}
                {entry.decision} · {entry.valueStatus}
                <p className="table-secondary">
                  {entry.rationale} · {entry.provenance} · {entry.reviewerLabel}{" "}
                  ·{" "}
                  {new Date(entry.verifiedAt).toLocaleString("en-PH", {
                    timeZone: "Asia/Manila",
                  })}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p>No verification decisions recorded.</p>
        )}
      </div>
    </section>
  );
}
