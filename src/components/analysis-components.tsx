import type { ReactNode } from "react";

export function PageIntro({
  eyebrow,
  title,
  description,
}: {
  eyebrow: string;
  title: string;
  description: string;
}) {
  return (
    <header className="page-intro">
      <p className="eyebrow">{eyebrow}</p>
      <h2>{title}</h2>
      <p>{description}</p>
    </header>
  );
}

export function SyntheticNotice() {
  return (
    <section
      className="alert alert-warning synthetic-notice"
      role="note"
      aria-label="Data notice"
    >
      <strong>Synthetic demonstration</strong>
      <p>
        Every publisher, article, event, relationship, and evidence reference on
        this screen is fictional. Nothing here is a real-world assessment.
      </p>
    </section>
  );
}

export function AnalysisPanel({
  id,
  title,
  description,
  children,
}: {
  id?: string;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="analysis-panel card bg-base-100" id={id}>
      <div className="analysis-panel-body card-body">
        <div className="analysis-panel-heading">
          <h3>{title}</h3>
          {description ? <p>{description}</p> : null}
        </div>
        {children}
      </div>
    </section>
  );
}

export function MethodologyNote({ children }: { children: ReactNode }) {
  return <p className="methodology-note">{children}</p>;
}

export function StatusTag({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "warning" | "info";
}) {
  const badgeTone =
    tone === "warning"
      ? "badge-warning"
      : tone === "info"
        ? "badge-info"
        : "badge-neutral";

  return (
    <span className={`badge badge-outline status-tag ${badgeTone}`}>
      {children}
    </span>
  );
}
