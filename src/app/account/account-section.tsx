import type { ReactNode } from "react";

export function AccountSection({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className="grid gap-3 rounded-2xl border border-base-300 bg-base-100 p-5"
    >
      <div className="grid gap-1">
        <h2 id={id} className="m-0 text-lg">
          {title}
        </h2>
        {description ? (
          <p className="m-0 text-sm opacity-70">{description}</p>
        ) : null}
      </div>
      {children}
    </section>
  );
}
