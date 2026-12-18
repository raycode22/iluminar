# ADR-004: Multi-Format Ingestion and Future Crawler

- Status: Accepted direction; each platform adapter requires separate policy review.
- Decision: RSS/Atom first. Approved APIs, sitemaps, and permitted public pages may be added as needed. All ingestion sources feed one TypeScript validation, normalization, deduplication, provenance, and persistence pipeline.
- Decision: A custom crawler is optional and deferred; if needed, implement it in TypeScript for publicly accessible sources where permitted.
- Decision: Model publisher, newsroom, show, creator, channel, source endpoint, and content item as distinct entities. Support articles, podcasts, videos, posts, livestreams, and other formats only when a compliant ingestion method exists.
- Rationale: Iluminar aims to compare Philippine coverage across digital media without assuming every platform is scrapeable or that public visibility grants reuse rights.
- Constraints: Respect publisher/platform terms, API policies, robots policies, rate limits, access controls, copyright, retention rules, and applicable law. Do not bypass blocks, authentication, paywalls, or platform controls.
- Consequences: Platform-specific ingestion coverage and limitations must be visible. Do not claim exhaustive coverage. Crawler work begins only after RSS/API ingestion needs are demonstrated and legal/policy review is complete.
