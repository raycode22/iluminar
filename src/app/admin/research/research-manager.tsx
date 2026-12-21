"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { z } from "zod";
import {
  editorialOrientationCategories,
  editorialOrientationLabels,
} from "@/domain/media-intelligence";
import { formatManilaDate } from "@/lib/presentation";

const findingTypeOptions = [
  { value: "ownership", label: "Ownership" },
  { value: "affiliation", label: "Affiliation" },
  { value: "funding", label: "Funding" },
  { value: "syndication", label: "Syndication" },
  { value: "conflict_disclosure", label: "Conflict disclosure" },
  { value: "identity", label: "Identity" },
  { value: "other", label: "Other" },
] as const;

const statusOptions = [
  { value: "proposed", label: "Proposed" },
  { value: "needs_more_evidence", label: "Needs more evidence" },
  { value: "escalated", label: "Escalated" },
  { value: "verified", label: "Verified" },
  { value: "rejected", label: "Rejected" },
] as const;

const sourceKindOptions = [
  { value: "primary", label: "Primary" },
  { value: "secondary", label: "Secondary" },
  { value: "self_published", label: "Self-published" },
  { value: "directory", label: "Directory" },
  { value: "unknown", label: "Unknown" },
] as const;

const orientationStateOptions = [
  {
    value: "category_assigned",
    label: "Category assigned",
    description:
      "One descriptive category is assigned for the disclosed scope and period.",
  },
  {
    value: "unclassified",
    label: "Unclassified",
    description:
      "No category is assigned. This is an honest empty state, not a hidden label.",
  },
  {
    value: "insufficient_evidence",
    label: "Insufficient evidence",
    description:
      "The available evidence does not support a category for this scope.",
  },
  {
    value: "under_review",
    label: "Under review",
    description: "A proposed assessment is being examined by a reviewer.",
  },
] as const;

const categoryOptions = editorialOrientationCategories.map((value) => ({
  value,
  label: editorialOrientationLabels[value],
}));

type FindingType = (typeof findingTypeOptions)[number]["value"];
type SourceKind = (typeof sourceKindOptions)[number]["value"];
type OrientationState = (typeof orientationStateOptions)[number]["value"];
type ActionMode = "review" | "escalate" | "propose";

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const findingSchema = z.looseObject({
  id: z.string(),
  subjectEntityId: z.string(),
  subjectEntityName: z.string().nullable().optional(),
  findingType: z.string(),
  proposedRelationshipType: z.string().nullable().optional(),
  proposedRelatedEntityId: z.string().nullable().optional(),
  proposedRelatedEntityName: z.string().nullable().optional(),
  summary: z.string(),
  methodologyVersion: z.string().optional(),
  researcherLabel: z.string().optional(),
  status: z.string(),
  statusReason: z.string().nullable().optional(),
  createdAt: z.string(),
  evidenceCount: z.number().optional(),
  dependencyCount: z.number().optional(),
});

const listResponseSchema = z.object({
  data: z.array(findingSchema),
  limit: z.number().optional(),
});

const directoryEntrySchema = z.looseObject({
  entityId: z.string().nullable().optional(),
  displayName: z.string(),
});

const directoryResponseSchema = z.object({
  data: z.array(directoryEntrySchema),
  pagination: z.object({ total: z.number() }).optional(),
});

type Finding = z.infer<typeof findingSchema>;
type PublisherOption = { entityId: string; displayName: string };

type ListState =
  | { kind: "loading" }
  | { kind: "unauthorized"; status: number }
  | { kind: "unavailable"; message: string }
  | { kind: "error"; message: string }
  | { kind: "ready"; findings: Finding[] };

type ResearchFailure = {
  status: number;
  code: string | null;
  message: string;
  reason: string | null;
};

type EvidenceDraft = {
  sourceUrl: string;
  sourceTitle: string;
  publishedAt: string;
  sourceKind: SourceKind;
  note: string;
};

function emptyEvidence(): EvidenceDraft {
  return {
    sourceUrl: "",
    sourceTitle: "",
    publishedAt: "",
    sourceKind: "primary",
    note: "",
  };
}

function labelFor(
  options: readonly { value: string; label: string }[],
  value: string | null | undefined,
) {
  if (!value) return "Not recorded";
  return (
    options.find((option) => option.value === value)?.label ??
    value.replaceAll("_", " ")
  );
}

function statusBadgeClass(status: string) {
  switch (status) {
    case "verified":
      return "badge-success";
    case "rejected":
      return "badge-error";
    case "escalated":
    case "needs_more_evidence":
      return "badge-warning";
    default:
      return "badge-info";
  }
}

function insufficientReason(reason: string) {
  switch (reason) {
    case "finding_not_verified":
      return "The finding must be verified before an orientation can be proposed.";
    case "insufficient_independent_evidence":
      return "The references are not independent enough to propose an orientation.";
    default:
      return reason.replaceAll("_", " ");
  }
}

async function readResearchFailure(
  response: Response,
): Promise<ResearchFailure> {
  let code: string | null = null;
  let message: string | null = null;
  let reason: string | null = null;
  try {
    const payload: unknown = await response.json();
    if (payload && typeof payload === "object" && "error" in payload) {
      const error = (payload as { error?: unknown }).error;
      if (error && typeof error === "object") {
        const record = error as Record<string, unknown>;
        if (typeof record.code === "string") code = record.code.slice(0, 80);
        if (typeof record.message === "string") {
          message = record.message.slice(0, 300);
        }
        const details = record.details;
        if (
          details &&
          typeof details === "object" &&
          "reason" in details &&
          typeof (details as Record<string, unknown>).reason === "string"
        ) {
          reason = (
            (details as Record<string, unknown>).reason as string
          ).slice(0, 120);
        }
      } else if (typeof error === "string") {
        message = error.slice(0, 300);
      }
    }
  } catch {
    // A non-JSON error body is treated as opaque.
  }
  return {
    status: response.status,
    code,
    message: message ?? `Request failed with status ${response.status}.`,
    reason,
  };
}

function EvidenceRows({
  rows,
  onChange,
}: {
  rows: EvidenceDraft[];
  onChange: (rows: EvidenceDraft[]) => void;
}) {
  return (
    <div className="grid gap-3">
      {rows.map((row, index) => (
        <fieldset
          key={index}
          className="grid min-w-0 gap-2 rounded-xl border border-base-300 p-3"
        >
          <legend className="px-1 text-sm font-semibold">
            Evidence reference {index + 1}
          </legend>
          <label className="grid gap-1 text-sm">
            Source URL (required)
            <input
              className="input input-bordered input-sm w-full min-w-0"
              type="url"
              value={row.sourceUrl}
              onChange={(event) =>
                onChange(
                  rows.map((entry, entryIndex) =>
                    entryIndex === index
                      ? { ...entry, sourceUrl: event.target.value }
                      : entry,
                  ),
                )
              }
              placeholder="https://example.org/evidence"
            />
          </label>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="grid gap-1 text-sm">
              Source title (optional)
              <input
                className="input input-bordered input-sm w-full min-w-0"
                value={row.sourceTitle}
                onChange={(event) =>
                  onChange(
                    rows.map((entry, entryIndex) =>
                      entryIndex === index
                        ? { ...entry, sourceTitle: event.target.value }
                        : entry,
                    ),
                  )
                }
              />
            </label>
            <label className="grid gap-1 text-sm">
              Published date (optional)
              <input
                className="input input-bordered input-sm w-full min-w-0"
                type="date"
                value={row.publishedAt}
                onChange={(event) =>
                  onChange(
                    rows.map((entry, entryIndex) =>
                      entryIndex === index
                        ? { ...entry, publishedAt: event.target.value }
                        : entry,
                    ),
                  )
                }
              />
            </label>
            <label className="grid gap-1 text-sm">
              Source kind
              <select
                className="select select-bordered select-sm w-full min-w-0"
                value={row.sourceKind}
                onChange={(event) =>
                  onChange(
                    rows.map((entry, entryIndex) =>
                      entryIndex === index
                        ? {
                            ...entry,
                            sourceKind: event.target.value as SourceKind,
                          }
                        : entry,
                    ),
                  )
                }
              >
                {sourceKindOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-sm">
              Note (required, at least 3 characters)
              <input
                className="input input-bordered input-sm w-full min-w-0"
                value={row.note}
                onChange={(event) =>
                  onChange(
                    rows.map((entry, entryIndex) =>
                      entryIndex === index
                        ? { ...entry, note: event.target.value }
                        : entry,
                    ),
                  )
                }
              />
            </label>
          </div>
          <button
            className="btn btn-ghost btn-xs justify-self-start"
            type="button"
            onClick={() => onChange(rows.filter((_, i) => i !== index))}
            disabled={rows.length === 1}
          >
            Remove this reference
          </button>
        </fieldset>
      ))}
      <button
        className="btn btn-outline btn-sm justify-self-start"
        type="button"
        onClick={() => onChange([...rows, emptyEvidence()])}
      >
        Add evidence reference
      </button>
    </div>
  );
}

function EntityPicker({
  label,
  value,
  onChange,
  optional = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  optional?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<PublisherOption[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [state, setState] = useState<
    "idle" | "loading" | "ready" | "unavailable"
  >("idle");

  async function search() {
    setState("loading");
    try {
      const params = new URLSearchParams({ page: "1", pageSize: "25" });
      if (query.trim()) params.set("search", query.trim());
      const response = await fetch(`/api/source-directory?${params}`, {
        cache: "no-store",
      });
      if (!response.ok) {
        setState("unavailable");
        return;
      }
      const parsed = directoryResponseSchema.safeParse(await response.json());
      if (!parsed.success) {
        setState("unavailable");
        return;
      }
      setOptions(
        parsed.data.data.flatMap((entry) =>
          entry.entityId
            ? [{ entityId: entry.entityId, displayName: entry.displayName }]
            : [],
        ),
      );
      setTotal(parsed.data.pagination?.total ?? null);
      setState("ready");
    } catch {
      setState("unavailable");
    }
  }

  return (
    <div className="grid gap-2 rounded-xl border border-base-300 p-3">
      <label className="grid gap-1 text-sm">
        {label}
        {optional ? " (optional)" : ""}
        <input
          className="input input-bordered input-sm w-full min-w-0"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder="Entity UUID"
        />
      </label>
      <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
        <label className="grid gap-1 text-sm">
          Find a registered publisher
          <input
            className="input input-bordered input-sm w-full min-w-0"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Publisher name"
          />
        </label>
        <button
          className="btn btn-outline btn-sm self-end"
          type="button"
          onClick={search}
          disabled={state === "loading"}
        >
          {state === "loading" ? "Searching…" : "Search"}
        </button>
      </div>
      {state === "ready" ? (
        options.length === 0 ? (
          <p className="m-0 text-xs opacity-70">
            No registered publisher matched that search.
          </p>
        ) : (
          <ul className="grid max-h-48 list-none gap-1 overflow-y-auto p-0">
            {options.map((option) => (
              <li key={option.entityId}>
                <button
                  className={`btn btn-ghost btn-xs w-full justify-start ${
                    value === option.entityId ? "bg-base-200" : ""
                  }`}
                  type="button"
                  onClick={() => onChange(option.entityId)}
                  aria-pressed={value === option.entityId}
                >
                  {option.displayName}
                </button>
              </li>
            ))}
          </ul>
        )
      ) : null}
      {state === "unavailable" ? (
        <p className="m-0 text-xs opacity-70">
          The publisher directory is unavailable. You can still paste an entity
          UUID.
        </p>
      ) : null}
      {total === null || state !== "ready" ? null : (
        <p className="m-0 text-xs opacity-70">
          Showing {options.length} of {total} registered publishers.
        </p>
      )}
    </div>
  );
}

export function ResearchManager({
  initialSubjectEntityId,
}: {
  initialSubjectEntityId: string;
}) {
  const [query, setQuery] = useState({
    subjectEntityId: initialSubjectEntityId,
    status: "",
    findingType: "",
    limit: "50",
  });
  const [draftFilters, setDraftFilters] = useState(query);
  const [list, setList] = useState<ListState>({ kind: "loading" });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [action, setAction] = useState<ActionMode>("review");
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    tone: "success" | "error";
    message: string;
  } | null>(null);

  const [proposal, setProposal] = useState({
    subjectEntityId: initialSubjectEntityId,
    findingType: "ownership" as FindingType,
    proposedRelationshipType: "",
    proposedRelatedEntityId: "",
    summary: "",
    methodologyVersion: "",
    researcherLabel: "",
    dependencies: "",
    evidenceReferences: [emptyEvidence()],
  });
  const [reviewForm, setReviewForm] = useState({
    decision: "verify",
    rationale: "",
    reviewerLabel: "",
  });
  const [escalateForm, setEscalateForm] = useState({
    reason: "",
    reviewerLabel: "",
  });
  const [proposeForm, setProposeForm] = useState({
    category: "",
    state: "category_assigned" as OrientationState,
    scope: "publisher",
    periodStart: "",
    periodEnd: "",
    rationale: "",
    reviewerLabel: "",
  });

  const load = useCallback(
    async (signal?: AbortSignal) => {
      const params = new URLSearchParams({ limit: query.limit });
      if (query.subjectEntityId.trim()) {
        params.set("subjectEntityId", query.subjectEntityId.trim());
      }
      if (query.status) params.set("status", query.status);
      if (query.findingType) params.set("findingType", query.findingType);
      try {
        const response = await fetch(`/api/admin/research?${params}`, {
          signal,
          cache: "no-store",
        });
        if (response.status === 401 || response.status === 403) {
          setList({ kind: "unauthorized", status: response.status });
          return;
        }
        if (response.status === 404) {
          setList({
            kind: "unavailable",
            message:
              "The research administration API is not available in this deployment yet. No findings are displayed or changed.",
          });
          return;
        }
        if (!response.ok) {
          const failure = await readResearchFailure(response);
          setList({
            kind: "error",
            message: `${failure.message} Nothing is estimated.`,
          });
          return;
        }
        const parsed = listResponseSchema.safeParse(await response.json());
        if (!parsed.success) {
          setList({
            kind: "error",
            message:
              "The research administration API returned an unexpected shape.",
          });
          return;
        }
        setList({ kind: "ready", findings: parsed.data.data });
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
        setList({
          kind: "error",
          message: "Research findings could not be loaded. Try again.",
        });
      }
    },
    [query],
  );

  useEffect(() => {
    const controller = new AbortController();
    // The state updates happen after the awaited API response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const findings = list.kind === "ready" ? list.findings : [];
  const selected =
    findings.find((finding) => finding.id === selectedId) ?? null;

  function validateEvidence(rows: EvidenceDraft[]) {
    const filtered = rows.filter(
      (row) =>
        row.sourceUrl.trim() ||
        row.sourceTitle.trim() ||
        row.publishedAt ||
        row.note.trim(),
    );
    if (filtered.length === 0) return null;
    for (const row of filtered) {
      try {
        const url = new URL(row.sourceUrl.trim());
        if (!["http:", "https:"].includes(url.protocol)) return null;
      } catch {
        return null;
      }
      if (row.note.trim().length < 3) return null;
    }
    return filtered.map((row) => ({
      sourceUrl: row.sourceUrl.trim(),
      sourceTitle: row.sourceTitle.trim() || undefined,
      publishedAt: row.publishedAt || undefined,
      sourceKind: row.sourceKind,
      note: row.note.trim(),
    }));
  }

  async function submitProposal(event: FormEvent) {
    event.preventDefault();
    setNotice(null);
    if (!uuidPattern.test(proposal.subjectEntityId.trim())) {
      setNotice({
        tone: "error",
        message: "Choose a registered publisher or paste a valid subject UUID.",
      });
      return;
    }
    if (
      proposal.proposedRelatedEntityId.trim() &&
      !uuidPattern.test(proposal.proposedRelatedEntityId.trim())
    ) {
      setNotice({
        tone: "error",
        message: "The related entity ID must be a UUID.",
      });
      return;
    }
    const dependencies = proposal.dependencies
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);
    if (dependencies.some((value) => !uuidPattern.test(value))) {
      setNotice({
        tone: "error",
        message: "Every dependency must be a finding UUID.",
      });
      return;
    }
    if (proposal.summary.trim().length < 10) {
      setNotice({
        tone: "error",
        message: "The summary must be at least 10 characters.",
      });
      return;
    }
    if (!proposal.methodologyVersion.trim()) {
      setNotice({
        tone: "error",
        message: "A methodology version is required.",
      });
      return;
    }
    const evidenceReferences = validateEvidence(proposal.evidenceReferences);
    if (!evidenceReferences) {
      setNotice({
        tone: "error",
        message:
          "Each evidence reference needs an http(s) URL and a note of at least 3 characters.",
      });
      return;
    }

    setBusy("create");
    try {
      const response = await fetch("/api/admin/research", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          subjectEntityId: proposal.subjectEntityId.trim(),
          findingType: proposal.findingType,
          proposedRelationshipType:
            proposal.proposedRelationshipType.trim() || undefined,
          proposedRelatedEntityId:
            proposal.proposedRelatedEntityId.trim() || undefined,
          summary: proposal.summary.trim(),
          evidenceReferences,
          methodologyVersion: proposal.methodologyVersion.trim(),
          researcherLabel: proposal.researcherLabel.trim() || undefined,
          dependencies: dependencies.length > 0 ? dependencies : undefined,
        }),
      });
      if (response.status === 401 || response.status === 403) {
        setList({ kind: "unauthorized", status: response.status });
        return;
      }
      if (!response.ok) {
        const failure = await readResearchFailure(response);
        setNotice({
          tone: "error",
          message: `${failure.message}${
            failure.reason ? ` (${insufficientReason(failure.reason)})` : ""
          }`,
        });
        return;
      }
      setNotice({
        tone: "success",
        message:
          "Research finding recorded as a proposal. No relationship was created.",
      });
      setProposal((current) => ({
        ...current,
        summary: "",
        evidenceReferences: [emptyEvidence()],
      }));
      await load();
    } catch {
      setNotice({ tone: "error", message: "The finding could not be saved." });
    } finally {
      setBusy(null);
    }
  }

  async function submitReview(event: FormEvent) {
    event.preventDefault();
    if (!selected) return;
    setNotice(null);
    if (reviewForm.rationale.trim().length < 10) {
      setNotice({
        tone: "error",
        message: "A review rationale of at least 10 characters is required.",
      });
      return;
    }
    setBusy("review");
    try {
      const response = await fetch(
        `/api/admin/research/${selected.id}/review`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            decision: reviewForm.decision,
            rationale: reviewForm.rationale.trim(),
            reviewerLabel: reviewForm.reviewerLabel.trim() || undefined,
          }),
        },
      );
      if (response.status === 401 || response.status === 403) {
        setList({ kind: "unauthorized", status: response.status });
        return;
      }
      if (!response.ok) {
        const failure = await readResearchFailure(response);
        setNotice({ tone: "error", message: failure.message });
        return;
      }
      setNotice({
        tone: "success",
        message:
          reviewForm.decision === "verify"
            ? "Finding verified. Relationships still require their own review."
            : "Finding rejected. The original row is kept.",
      });
      setReviewForm({ decision: "verify", rationale: "", reviewerLabel: "" });
      await load();
    } catch {
      setNotice({ tone: "error", message: "The review could not be saved." });
    } finally {
      setBusy(null);
    }
  }

  async function submitEscalation(event: FormEvent) {
    event.preventDefault();
    if (!selected) return;
    setNotice(null);
    if (escalateForm.reason.trim().length < 10) {
      setNotice({
        tone: "error",
        message: "An escalation reason of at least 10 characters is required.",
      });
      return;
    }
    setBusy("escalate");
    try {
      const response = await fetch(
        `/api/admin/research/${selected.id}/escalate`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            reason: escalateForm.reason.trim(),
            reviewerLabel: escalateForm.reviewerLabel.trim() || undefined,
          }),
        },
      );
      if (response.status === 401 || response.status === 403) {
        setList({ kind: "unauthorized", status: response.status });
        return;
      }
      if (!response.ok) {
        const failure = await readResearchFailure(response);
        setNotice({ tone: "error", message: failure.message });
        return;
      }
      setNotice({
        tone: "success",
        message:
          "Finding escalated for a broader look. This does not verify it.",
      });
      setEscalateForm({ reason: "", reviewerLabel: "" });
      await load();
    } catch {
      setNotice({
        tone: "error",
        message: "The escalation could not be saved.",
      });
    } finally {
      setBusy(null);
    }
  }

  async function submitOrientationProposal(event: FormEvent) {
    event.preventDefault();
    if (!selected) return;
    setNotice(null);
    if (proposeForm.scope.trim().length < 3) {
      setNotice({
        tone: "error",
        message: "A scope of at least 3 characters is required.",
      });
      return;
    }
    if (proposeForm.rationale.trim().length < 20) {
      setNotice({
        tone: "error",
        message: "A rationale of at least 20 characters is required.",
      });
      return;
    }
    if (proposeForm.state === "category_assigned" && !proposeForm.category) {
      setNotice({
        tone: "error",
        message: "Choose a category when the state is “Category assigned”.",
      });
      return;
    }
    if (
      proposeForm.periodStart &&
      proposeForm.periodEnd &&
      proposeForm.periodEnd <= proposeForm.periodStart
    ) {
      setNotice({
        tone: "error",
        message: "The period end must be later than the period start.",
      });
      return;
    }
    setBusy("propose");
    try {
      const response = await fetch(
        `/api/admin/research/${selected.id}/propose-orientation`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            category:
              proposeForm.state === "category_assigned"
                ? proposeForm.category
                : null,
            state: proposeForm.state,
            scope: proposeForm.scope.trim(),
            periodStart: proposeForm.periodStart || undefined,
            periodEnd: proposeForm.periodEnd || undefined,
            rationale: proposeForm.rationale.trim(),
            reviewerLabel: proposeForm.reviewerLabel.trim() || undefined,
          }),
        },
      );
      if (response.status === 401 || response.status === 403) {
        setList({ kind: "unauthorized", status: response.status });
        return;
      }
      if (response.status === 409) {
        const failure = await readResearchFailure(response);
        setNotice({
          tone: "error",
          message: `Insufficient evidence: ${failure.message}${
            failure.reason ? ` ${insufficientReason(failure.reason)}` : ""
          }`,
        });
        return;
      }
      if (!response.ok) {
        const failure = await readResearchFailure(response);
        setNotice({ tone: "error", message: failure.message });
        return;
      }
      setNotice({
        tone: "success",
        message:
          "Draft orientation proposal created. It is not a finding or a published category.",
      });
      setProposeForm((current) => ({ ...current, rationale: "" }));
      await load();
    } catch {
      setNotice({
        tone: "error",
        message: "The orientation proposal could not be saved.",
      });
    } finally {
      setBusy(null);
    }
  }

  if (list.kind === "unauthorized") {
    return (
      <div className="grid gap-2 rounded-2xl border border-warning bg-warning/10 p-4">
        <strong>
          {list.status === 401 ? "Sign in required" : "Not authorized"}
        </strong>
        <p className="m-0 text-sm">
          {list.status === 401
            ? "Your session is missing or expired."
            : "Your account cannot manage research findings."}
        </p>
        <Link className="quiet-link" href="/login?next=%2Fadmin%2Fresearch">
          Go to sign in
        </Link>
      </div>
    );
  }

  return (
    <div className="grid gap-4">
      {notice ? (
        <p
          className={`m-0 rounded-xl border p-3 text-sm ${
            notice.tone === "success"
              ? "border-success bg-success/10"
              : "border-error bg-error/10"
          }`}
          role={notice.tone === "success" ? "status" : "alert"}
        >
          {notice.message}
        </p>
      ) : null}

      <p className="m-0 rounded-xl border border-base-300 bg-base-100 p-3 text-sm">
        A research finding is a proposal, not a confirmed relationship. No
        ownership, affiliation, funding, syndication, conflict, or identity
        relationship is asserted until a human verifies the finding. A
        documented relationship is not evidence of misconduct or editorial
        interference.
      </p>

      <section
        className="grid gap-3 rounded-2xl border border-base-300 bg-base-100 p-4"
        aria-labelledby="research-list-heading"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="research-list-heading" className="m-0 text-lg">
            Stored findings
          </h2>
          <button
            className="btn btn-outline btn-xs"
            type="button"
            onClick={() => {
              setList({ kind: "loading" });
              void load();
            }}
          >
            Refresh
          </button>
        </div>

        <form
          className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4"
          onSubmit={(event) => {
            event.preventDefault();
            setQuery(draftFilters);
          }}
        >
          <label className="grid gap-1 text-sm">
            Subject entity ID
            <input
              className="input input-bordered input-sm w-full min-w-0"
              value={draftFilters.subjectEntityId}
              onChange={(event) =>
                setDraftFilters((current) => ({
                  ...current,
                  subjectEntityId: event.target.value,
                }))
              }
              placeholder="Any subject"
            />
          </label>
          <label className="grid gap-1 text-sm">
            Status
            <select
              className="select select-bordered select-sm w-full min-w-0"
              value={draftFilters.status}
              onChange={(event) =>
                setDraftFilters((current) => ({
                  ...current,
                  status: event.target.value,
                }))
              }
            >
              <option value="">Any status</option>
              {statusOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            Finding type
            <select
              className="select select-bordered select-sm w-full min-w-0"
              value={draftFilters.findingType}
              onChange={(event) =>
                setDraftFilters((current) => ({
                  ...current,
                  findingType: event.target.value,
                }))
              }
            >
              <option value="">Any type</option>
              {findingTypeOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            Limit
            <select
              className="select select-bordered select-sm w-full min-w-0"
              value={draftFilters.limit}
              onChange={(event) =>
                setDraftFilters((current) => ({
                  ...current,
                  limit: event.target.value,
                }))
              }
            >
              {["25", "50", "100", "200"].map((value) => (
                <option key={value} value={value}>
                  {value} rows
                </option>
              ))}
            </select>
          </label>
          <button
            className="btn btn-outline btn-sm justify-self-start sm:col-span-2 lg:col-span-4"
            type="submit"
          >
            Apply filters
          </button>
        </form>

        {list.kind === "loading" ? (
          <p role="status" className="m-0 text-sm">
            Loading research findings…
          </p>
        ) : list.kind === "ready" ? (
          <>
            <p className="m-0 text-sm opacity-70">
              {findings.length} finding{findings.length === 1 ? "" : "s"} shown
              (bounded to {query.limit}).
            </p>
            {findings.length === 0 ? (
              <p role="status" className="m-0 text-sm">
                No research findings match the current filters.
              </p>
            ) : (
              <ul className="grid list-none gap-2 p-0 xl:grid-cols-2">
                {findings.map((finding) => (
                  <li
                    key={finding.id}
                    className="grid min-w-0 gap-1 rounded-xl border border-base-300 p-3"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="min-w-0 break-words">
                        {finding.subjectEntityName ?? finding.subjectEntityId}
                      </strong>
                      <span
                        className={`badge badge-outline badge-sm ${statusBadgeClass(finding.status)}`}
                      >
                        {labelFor(statusOptions, finding.status)}
                      </span>
                      <span className="signal-chip">
                        {labelFor(findingTypeOptions, finding.findingType)}
                      </span>
                      <span className="signal-chip">
                        {finding.evidenceCount ?? 0} evidence reference
                        {finding.evidenceCount === 1 ? "" : "s"}
                      </span>
                      <span className="signal-chip">
                        {finding.dependencyCount ?? 0} dependenc
                        {finding.dependencyCount === 1 ? "y" : "ies"}
                      </span>
                    </div>
                    <p className="m-0 text-sm">{finding.summary}</p>
                    <p className="m-0 text-xs opacity-70">
                      {formatManilaDate(finding.createdAt)} · methodology{" "}
                      {finding.methodologyVersion ?? "not supplied"} ·{" "}
                      {finding.researcherLabel ?? "researcher not supplied"}
                    </p>
                    {finding.proposedRelationshipType ||
                    finding.proposedRelatedEntityName ? (
                      <p className="m-0 text-xs opacity-70">
                        Proposed relationship:{" "}
                        {finding.proposedRelationshipType ??
                          "type not supplied"}
                        {finding.proposedRelatedEntityName
                          ? ` with ${finding.proposedRelatedEntityName}`
                          : ""}
                      </p>
                    ) : null}
                    {finding.statusReason ? (
                      <p className="m-0 text-xs opacity-70">
                        Status reason: {finding.statusReason}
                      </p>
                    ) : null}
                    <button
                      className="btn btn-outline btn-xs justify-self-start"
                      type="button"
                      onClick={() => {
                        setSelectedId(finding.id);
                        setAction("review");
                      }}
                    >
                      Review or act on this finding
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : (
          <div className="grid gap-2 rounded-xl border border-base-300 p-3">
            <strong>
              {list.kind === "unavailable"
                ? "Research administration is unavailable"
                : "Findings could not be loaded"}
            </strong>
            <p className="m-0 text-sm">{list.message}</p>
            <button
              className="btn btn-outline btn-sm justify-self-start"
              type="button"
              onClick={() => {
                setList({ kind: "loading" });
                void load();
              }}
            >
              Retry
            </button>
          </div>
        )}

        {selected ? (
          <div className="grid gap-3 rounded-xl border border-base-300 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="min-w-0 break-words">
                Act on: {selected.subjectEntityName ?? selected.subjectEntityId}
              </strong>
              <button
                className="btn btn-ghost btn-xs"
                type="button"
                onClick={() => setSelectedId(null)}
              >
                Close
              </button>
            </div>
            <div className="flex flex-wrap gap-1">
              {(
                [
                  ["review", "Review"],
                  ["escalate", "Escalate"],
                  ["propose", "Propose orientation"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  className={`btn btn-sm ${
                    action === value ? "btn-primary" : "btn-outline"
                  }`}
                  type="button"
                  aria-pressed={action === value}
                  onClick={() => setAction(value)}
                >
                  {label}
                </button>
              ))}
            </div>

            {action === "review" ? (
              <form className="grid gap-2" onSubmit={submitReview}>
                <label className="grid gap-1 text-sm">
                  Decision
                  <select
                    className="select select-bordered select-sm w-full min-w-0"
                    value={reviewForm.decision}
                    onChange={(event) =>
                      setReviewForm((current) => ({
                        ...current,
                        decision: event.target.value,
                      }))
                    }
                  >
                    <option value="verify">Verify</option>
                    <option value="reject">Reject</option>
                  </select>
                </label>
                <label className="grid gap-1 text-sm">
                  Rationale (required)
                  <textarea
                    className="textarea textarea-bordered w-full min-w-0"
                    rows={3}
                    value={reviewForm.rationale}
                    onChange={(event) =>
                      setReviewForm((current) => ({
                        ...current,
                        rationale: event.target.value,
                      }))
                    }
                  />
                </label>
                <label className="grid gap-1 text-sm">
                  Reviewer label (optional)
                  <input
                    className="input input-bordered input-sm w-full min-w-0"
                    value={reviewForm.reviewerLabel}
                    onChange={(event) =>
                      setReviewForm((current) => ({
                        ...current,
                        reviewerLabel: event.target.value,
                      }))
                    }
                  />
                </label>
                <p className="m-0 text-xs opacity-70">
                  Verifying records a reviewed finding. It does not create an
                  ownership or affiliation relationship by itself.
                </p>
                <button
                  className="btn btn-primary btn-sm justify-self-start"
                  type="submit"
                  disabled={busy !== null}
                >
                  {busy === "review" ? "Saving…" : "Record review"}
                </button>
              </form>
            ) : null}

            {action === "escalate" ? (
              <form className="grid gap-2" onSubmit={submitEscalation}>
                <label className="grid gap-1 text-sm">
                  Escalation reason (required)
                  <textarea
                    className="textarea textarea-bordered w-full min-w-0"
                    rows={3}
                    value={escalateForm.reason}
                    onChange={(event) =>
                      setEscalateForm((current) => ({
                        ...current,
                        reason: event.target.value,
                      }))
                    }
                  />
                </label>
                <label className="grid gap-1 text-sm">
                  Reviewer label (optional)
                  <input
                    className="input input-bordered input-sm w-full min-w-0"
                    value={escalateForm.reviewerLabel}
                    onChange={(event) =>
                      setEscalateForm((current) => ({
                        ...current,
                        reviewerLabel: event.target.value,
                      }))
                    }
                  />
                </label>
                <p className="m-0 text-xs opacity-70">
                  Escalation asks for a broader look. It is not a verification
                  and does not assert a relationship.
                </p>
                <button
                  className="btn btn-primary btn-sm justify-self-start"
                  type="submit"
                  disabled={busy !== null}
                >
                  {busy === "escalate" ? "Saving…" : "Escalate finding"}
                </button>
              </form>
            ) : null}

            {action === "propose" ? (
              <form className="grid gap-2" onSubmit={submitOrientationProposal}>
                <p className="m-0 rounded-xl border border-dashed border-base-300 p-2 text-xs">
                  A proposed orientation is a draft only. It does not change the
                  publisher profile and is not a finding. Insufficient evidence
                  is reported with the server reason.
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="grid gap-1 text-sm">
                    Category
                    <select
                      className="select select-bordered select-sm w-full min-w-0"
                      value={proposeForm.category}
                      disabled={proposeForm.state !== "category_assigned"}
                      onChange={(event) =>
                        setProposeForm((current) => ({
                          ...current,
                          category: event.target.value,
                        }))
                      }
                    >
                      <option value="">No category</option>
                      {categoryOptions.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="grid gap-1 text-sm">
                    State
                    <select
                      className="select select-bordered select-sm w-full min-w-0"
                      value={proposeForm.state}
                      onChange={(event) =>
                        setProposeForm((current) => ({
                          ...current,
                          state: event.target.value as OrientationState,
                        }))
                      }
                    >
                      {orientationStateOptions.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="grid gap-1 text-sm">
                    Scope
                    <input
                      className="input input-bordered input-sm w-full min-w-0"
                      value={proposeForm.scope}
                      onChange={(event) =>
                        setProposeForm((current) => ({
                          ...current,
                          scope: event.target.value,
                        }))
                      }
                    />
                  </label>
                  <label className="grid gap-1 text-sm">
                    Period start (optional)
                    <input
                      className="input input-bordered input-sm w-full min-w-0"
                      type="date"
                      value={proposeForm.periodStart}
                      onChange={(event) =>
                        setProposeForm((current) => ({
                          ...current,
                          periodStart: event.target.value,
                        }))
                      }
                    />
                  </label>
                  <label className="grid gap-1 text-sm">
                    Period end (optional)
                    <input
                      className="input input-bordered input-sm w-full min-w-0"
                      type="date"
                      value={proposeForm.periodEnd}
                      onChange={(event) =>
                        setProposeForm((current) => ({
                          ...current,
                          periodEnd: event.target.value,
                        }))
                      }
                    />
                  </label>
                  <label className="grid gap-1 text-sm">
                    Reviewer label (optional)
                    <input
                      className="input input-bordered input-sm w-full min-w-0"
                      value={proposeForm.reviewerLabel}
                      onChange={(event) =>
                        setProposeForm((current) => ({
                          ...current,
                          reviewerLabel: event.target.value,
                        }))
                      }
                    />
                  </label>
                </div>
                <p className="m-0 text-xs opacity-70">
                  {
                    orientationStateOptions.find(
                      (option) => option.value === proposeForm.state,
                    )?.description
                  }
                </p>
                <label className="grid gap-1 text-sm">
                  Rationale (required, at least 20 characters)
                  <textarea
                    className="textarea textarea-bordered w-full min-w-0"
                    rows={3}
                    value={proposeForm.rationale}
                    onChange={(event) =>
                      setProposeForm((current) => ({
                        ...current,
                        rationale: event.target.value,
                      }))
                    }
                  />
                </label>
                <button
                  className="btn btn-primary btn-sm justify-self-start"
                  type="submit"
                  disabled={busy !== null}
                >
                  {busy === "propose" ? "Saving…" : "Propose draft orientation"}
                </button>
              </form>
            ) : null}
          </div>
        ) : null}
      </section>

      <section
        className="grid gap-3 rounded-2xl border border-base-300 bg-base-100 p-4"
        aria-labelledby="research-record-heading"
      >
        <h2 id="research-record-heading" className="m-0 text-lg">
          Record a research finding
        </h2>
        <p className="m-0 text-sm opacity-70">
          Every reference is preserved with its source kind and note. The API
          requires at least one reference, and a methodology version. Recording
          a finding never creates a relationship.
        </p>
        <form className="grid gap-3" onSubmit={submitProposal}>
          <EntityPicker
            label="Subject publisher"
            value={proposal.subjectEntityId}
            onChange={(value) =>
              setProposal((current) => ({
                ...current,
                subjectEntityId: value,
              }))
            }
          />
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="grid gap-1 text-sm">
              Finding type
              <select
                className="select select-bordered select-sm w-full min-w-0"
                value={proposal.findingType}
                onChange={(event) =>
                  setProposal((current) => ({
                    ...current,
                    findingType: event.target.value as FindingType,
                  }))
                }
              >
                {findingTypeOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-sm">
              Proposed relationship type (optional)
              <input
                className="input input-bordered input-sm w-full min-w-0"
                value={proposal.proposedRelationshipType}
                onChange={(event) =>
                  setProposal((current) => ({
                    ...current,
                    proposedRelationshipType: event.target.value,
                  }))
                }
                placeholder="e.g. common owner"
              />
            </label>
            <label className="grid gap-1 text-sm">
              Methodology version
              <input
                className="input input-bordered input-sm w-full min-w-0"
                value={proposal.methodologyVersion}
                onChange={(event) =>
                  setProposal((current) => ({
                    ...current,
                    methodologyVersion: event.target.value,
                  }))
                }
                placeholder="e.g. research-2026.1"
              />
            </label>
            <label className="grid gap-1 text-sm">
              Researcher label (optional)
              <input
                className="input input-bordered input-sm w-full min-w-0"
                value={proposal.researcherLabel}
                onChange={(event) =>
                  setProposal((current) => ({
                    ...current,
                    researcherLabel: event.target.value,
                  }))
                }
              />
            </label>
          </div>
          <EntityPicker
            label="Proposed related entity"
            value={proposal.proposedRelatedEntityId}
            onChange={(value) =>
              setProposal((current) => ({
                ...current,
                proposedRelatedEntityId: value,
              }))
            }
            optional
          />
          <label className="grid gap-1 text-sm">
            Dependency finding IDs (optional, comma-separated UUIDs)
            <input
              className="input input-bordered input-sm w-full min-w-0"
              value={proposal.dependencies}
              onChange={(event) =>
                setProposal((current) => ({
                  ...current,
                  dependencies: event.target.value,
                }))
              }
            />
          </label>
          <label className="grid gap-1 text-sm">
            Summary (required, at least 10 characters)
            <textarea
              className="textarea textarea-bordered w-full min-w-0"
              rows={3}
              value={proposal.summary}
              onChange={(event) =>
                setProposal((current) => ({
                  ...current,
                  summary: event.target.value,
                }))
              }
            />
          </label>
          <EvidenceRows
            rows={proposal.evidenceReferences}
            onChange={(rows) =>
              setProposal((current) => ({
                ...current,
                evidenceReferences: rows,
              }))
            }
          />
          <button
            className="btn btn-primary btn-sm justify-self-start"
            type="submit"
            disabled={busy !== null}
          >
            {busy === "create" ? "Saving…" : "Record finding as a proposal"}
          </button>
        </form>
      </section>
    </div>
  );
}
