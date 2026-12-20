import Link from "next/link";
import { PageIntro, SyntheticNotice } from "@/components/analysis-components";

const demoViews = [
  ["Landscape", "/demo/landscape"],
  ["Story coverage comparison", "/demo/stories"],
  ["Stories and framing", "/demo/framing"],
  ["Coverage", "/demo/coverage"],
  ["Ownership", "/demo/ownership"],
  ["Claims", "/demo/claims"],
] as const;

export default function DemoPage() {
  return (
    <div className="analysis-page">
      <PageIntro
        eyebrow="Development only"
        title="Synthetic demonstration views"
        description="These views use fictional publishers, articles, stories, relationships, and evidence. They are never counted in real coverage analytics."
      />
      <SyntheticNotice />
      <ul className="story-list">
        {demoViews.map(([label, href]) => (
          <li key={href}>
            <Link className="inline-link" href={href}>
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
