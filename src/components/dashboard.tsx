import Link from "next/link";
import Image from "next/image";
import { LatestArticlesSummary } from "@/components/latest-articles-summary";

const destinations = [
  {
    href: "/articles",
    label: "Latest articles",
    detail: "Persisted feed records",
  },
  { href: "/stories", label: "Stories", detail: "Grouped coverage" },
  { href: "/sources", label: "Sources", detail: "Directory and verification" },
  {
    href: "/operations",
    label: "Operations",
    detail: "Runs and source health",
  },
] as const;

export function Dashboard() {
  return (
    <div className="dashboard">
      <section className="dashboard-brand card bg-base-100">
        <Image
          src="/iluminar-brand.png"
          alt="Iluminar logo"
          width={512}
          height={512}
        />
        <div className="dashboard-brand-copy">
          <p className="eyebrow">Philippine news intelligence</p>
          <h2>See Philippine news in context.</h2>
          <p>
            Compare how stories are covered across sources, framing, and
            evidence.
          </p>
        </div>
      </section>

      <section className="dashboard-grid">
        <LatestArticlesSummary />
      </section>

      <section className="notice alert alert-info" role="note">
        <strong>Real records only</strong>
        <span>
          This dashboard shows persisted articles and stories. No invented
          statistics or synthetic articles are counted here. Fictional
          demonstration views are available only at the explicitly labeled{" "}
          <Link href="/demo">/demo</Link> route.
        </span>
      </section>

      <section className="dashboard-grid">
        {destinations.map((destination) => (
          <article className="panel card bg-base-100" key={destination.href}>
            <div className="panel-heading">
              <div>
                <p className="eyebrow">{destination.detail}</p>
                <h2>
                  <Link href={destination.href}>{destination.label}</Link>
                </h2>
              </div>
            </div>
          </article>
        ))}
      </section>
    </div>
  );
}
