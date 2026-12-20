# Product Requirements Document — Iluminar

> **Strategic direction update (supersedes parts of this document):** Iluminar
> now operates as an AI-autonomous platform. The owner is the sole human
> orchestrator; routine research, verification, and analysis are performed by
> evaluated agents under policy. Sections that assume a human editorial workforce
> are superseded by [ADR-006](../adr/ADR-006-ai-autonomous-operating-model.md) and
> [the autonomous operating model](../AI/AUTONOMOUS-OPERATING-MODEL.md). Evidence,
> provenance, uncertainty disclosure, and publisher/provider restrictions remain
> authoritative.

## 1. Product definition

Iluminar is an original Philippine news intelligence and media-framing platform. It is inspired by the useful story-comparison concept popularized by Ground News, but its product identity, terminology, analytical framework, source coverage, and context are designed for the Philippines. It must not reduce Philippine media to a copied Western Left / Center / Right scale.

Iluminar helps readers discover important Philippine stories; compare coverage across national, regional, alternative, broadcast-affiliated, state, religiously backed, and creator-led digital sources; understand source orientation and ownership; inspect article framing; identify coverage disparities; and evaluate factual claims against traceable evidence.

## 2. Product promise

For a given Philippine story, a reader should be able to understand:

- Which identifiable sources covered it, in what digital formats, and when.
- How coverage volume and source diversity are distributed across locally defined source categories.
- How headlines, emphasis, quoted sources, evidence, and context differ.
- Which relevant source segments appear to give the story little or no attention, within the observed sample and time window.
- What is known—and not known—about source ownership, institutional relationships, and potential conflicts.
- Which factual claims have supporting, contradicting, mixed, or insufficient evidence.

Iluminar does not claim to measure all Philippine media or all content on every platform. Every display must state its source sample, coverage window, inclusion rules, and known limitations.

## 3. Product principles

- Philippine context first; no imported left/center/right default.
- Evidence before labels; uncertainty before false certainty.
- Separate orientation, editorial practice, article framing, claim assessment, and ownership.
- Compare like with like: same underlying event, comparable time window, and disclosed sample.
- Distinguish observed coverage gaps from claims about deliberate suppression or motive.
- Preserve original source links, provenance, timestamps, corrections, and methodology versions.
- Human review for consequential public classifications and disputed relationships.
- Respect copyright, platform terms, publisher policies, access controls, and applicable law.
- Accessible, responsive, low-friction, mobile-first experience.

## 4. Core analytical concepts

1. **Source entity:** A publisher, newsroom, broadcast brand, program, podcast, creator, channel, account, or other identifiable publishing actor. Model the entity and its individual feeds/channels separately.
2. **Media format and source type:** Multidimensional tags describing where and what a source is (e.g. regional, broadcast-affiliated, podcast, online-native). These are not mutually exclusive and do not imply political orientation.
3. **Editorial orientation:** A dated, evidence-backed assessment of recurring editorial/political tendencies in Philippine context. It can have a primary descriptive category plus issue-specific and historical observations; it is not a permanent moral or truth score.
4. **Editorial practice profile:** A separate assessment of verification, sourcing, corrections, transparency, and separation of reporting from opinion. It is not the same as political alignment.
5. **Article framing:** A specific article's language, emphasis, sources, omissions/context, tone, and narrative. Never assume it represents every item from the source.
6. **Story cluster:** A set of items covering the same underlying event or issue, with explainable membership, confidence, and correction controls.
7. **Coverage share:** A descriptive measure of the observed article/source sample for a stated story and time window. It is not audience reach, public opinion, influence, or total media attention unless separately measured.
8. **Coverage gap:** A statistically and editorially qualified disparity in observed coverage across defined source segments. It is not proof of suppression, coordination, or intent.
9. **Ownership/relationship record:** A sourced, dated relationship between a source and a parent company, beneficial owner, political actor, religious/institutional body, state agency, or other entity. Relationship type and evidence status must be explicit.
10. **Claim assessment:** A claim-level record linked to evidence supporting, contradicting, qualifying, or not resolving the claim.

## 5. Philippine Local Political Alignment Spectrum

Use the following five umbrella categories as the initial Philippine editorial-orientation vocabulary. These are descriptive working categories, not rigid ideological boxes or a mandatory one-label-per-source truth. Each classification must be dated, sourced, scoped, confidence-qualified, and revisable.

1. **Grassroots / Progressive Left** — recurring emphasis on labor, peasant, human-rights, social-justice, and systemic-reform advocacy. Example sources named during product planning include Bulatlat and Pinoy Weekly; examples are candidates for research, not pre-approved classifications.
2. **Opposition / Administration-Critical** — recurring watchdog, accountability, and critical coverage of the sitting Malacañang administration or governing coalition. This category is administration-relative and must be time-bounded; criticism alone does not establish a source's overall orientation. Example research candidates include Rappler, VERA Files, and PCIJ, without presuming a definitive label.
3. **Institutional / Corporate Center** — mainstream commercial or institutional newsrooms with broad-audience, straight-news, business, and institutional reporting traditions. This does not mean politically neutral, free of ownership interests, or uniformly centrist on every issue. Example research candidates include GMA News Online, ABS-CBN News, News5, Inquirer.net, and Philstar.com.
4. **Establishment / Pro-Administration** — recurring deference to or alignment with sitting government narratives, administration officials, or established conservative/business power structures. Government ownership, access to officials, or one favorable article is not sufficient by itself. Example research candidates include Manila Bulletin, The Manila Times, Daily Tribune, and PTV; each requires independent, dated evidence and separate ownership/control analysis.
5. **Populist / Factional-Partisan** — recurring alignment with a political dynasty, faction, regional power base, or organized ideological/religious movement, often expressed through personality-centered or highly partisan commentary. Religious affiliation alone is not proof of political alignment. Example research candidates include SMNI, Net 25, and selected political creator channels; these require entity-specific, evidence-based assessment.

### Classification rules

- Permit `Unclassified`, `Insufficient Evidence`, `Mixed / Issue-Dependent`, and `Under Review` states. Never force a category when evidence is inadequate.
- Do not assume an outlet, program, creator, or account shares the orientation of its owner, parent, network, or associated institution. Record relationships separately and assess editorial behavior independently.
- Support issue-specific orientation profiles and time periods. A source may be critical on governance but aligned on another issue.
- Do not use a single automated model output as a classification decision. Consequential public labels require the versioned decision policy, Evidence Ledger references, and Integrity review; owner escalation applies to restricted actions and adverse findings about identifiable people or organizations.
- Show evidence, rationale, counterevidence, scope, confidence, assessment date, reviewer status, and history.
- Do not infer orientation from a single article, headline, guest, quote, or political affiliation alone.
- The sitting administration is time-dependent; preserve historical administrations and the date range used for every administration-relative assessment.

## 6. Editorial practice and rigor assessment

Expose the proposed user-facing labels as a **profile**, not a single linear quality ranking:

- **Verified Rigorous** — documented, consistently demonstrated practices such as traceable primary sourcing, clear attribution, correction transparency, fact-checking/verification procedures, and separation of reporting and opinion.
- **Standard Editorial** — identifiable editorial process and baseline sourcing/correction practices, with some transparency limitations or uneven public documentation.
- **Opinion-Heavy** — a substantial share of the assessed source's output is commentary, advocacy, analysis, or personality-led opinion. This describes format/editorial mix and is not automatically a finding of poor factual rigor.
- **Unverified / Partisan** — use only with explicit reason codes showing either materially inadequate verification/transparency practices, or partisan advocacy presented without adequate distinction from reporting. Do not equate partisan with false, or treat this as a simple bottom rung.
- **Insufficient Evidence** — default when available evidence does not support a defensible assessment.

Because these labels describe partly different dimensions, the underlying model must store separate measures: verification/transparency practice, reporting-vs-opinion separation, and advocacy/partisanship indicators. The UI may display a concise profile, but must explain which dimension triggered each label. IFCN signatory status is relevant only where applicable to fact-checking operations; it is not a universal prerequisite for a news publisher to be considered rigorous.

## 6A. Analytical dimensions and product layers

Iluminar must analyze media using eight distinct dimensions: political alignment; institutional orientation; editorial perspective; ownership and interests; issue-based perspective; geographic perspective; coverage diversity; and article framing. These dimensions are related but must not be collapsed into a single political label, credibility score, or truth score. Their definitions, evidence requirements, and limitations are specified in `MEDIA-INTELLIGENCE-METHODOLOGY.md`.

The product is organized around three connected analytical layers:

1. **Media Landscape** — publisher, newsroom, program, podcast, creator, and channel profiles; ownership and institutional relationships; documented editorial orientation; issue-specific tendencies; geographic focus; and editorial-practice evidence.
2. **Coverage Comparison** — story/event clustering; observed coverage distribution; source and geographic diversity; Coverage Share Meter; Coverage Gap Alerts; and article-level Headline & Framing Matrix.
3. **Claim Analysis** — specific factual claims linked to traceable supporting, contradicting, qualifying, or inconclusive evidence, with source provenance, uncertainty, and human review.

A source's political orientation must never be used as a substitute for assessing its editorial rigor, an article's framing, or the factual accuracy of a claim. A publisher's profile must not be automatically imputed to every program, creator, or article associated with it.

## 7. Core product modules

### 7.1 Philippine Media Landscape

- Searchable source directory across publishers, programs, podcasts, creators, and channels.
- Profiles for ownership, source type, formats, geographic focus, editorial orientation, editorial-practice profile, assessment history, and source health.
- Clear separation between verified facts, attributed claims, unresolved allegations, and analysis.

### 7.2 Story Intelligence

- Trending and developing Philippine story clusters with timelines and source links.
- Cluster explanations, included/excluded article controls, event identity, location/topic tags, and update/correction history.
- Distinguish national, regional, and local events and coverage.

### 7.3 Coverage Share Meter

- Default high-level view groups sources into three broad display buckets:
  - **Grassroots / Watchdog & Administration-Critical** — aggregates Grassroots / Progressive Left and Opposition / Administration-Critical sources. This replaces the shorthand “Progressive / Watchdog” because watchdog/administration-critical coverage is not necessarily progressive.
  - **Institutional / Corporate Center** — aggregates the Institutional / Corporate Center category.
  - **Establishment / Factional** — aggregates Establishment / Pro-Administration and Populist / Factional-Partisan sources.
- Allow drill-down to the five-category spectrum and individual sources.
- Show the calculation basis, story/time window, number of articles, unique sources, duplicate handling, excluded items, and sample limitations.
- Do not present article share as audience share, reach, influence, public support, or objective importance.
- Do not use percentages when sample size or classification coverage is inadequate; show counts and a low-sample notice instead.

### 7.4 Coverage Gap Alerts

- **Establishment Coverage Gap:** a story substantially covered by grassroots/watchdog or administration-critical sources but comparatively under-covered by establishment/factional sources in the observed sample.
- **Mainstream Coverage Gap:** a story substantially covered by regional, alternative, grassroots, creator, or other non-mainstream sources but comparatively under-covered by major national institutional/commercial sources.
- **Cross-Spectrum Coverage Gap:** a story with substantial attention in one or more identifiable segments and materially limited attention across several other segments.
- Alerts must disclose source set, time window, minimum sample requirements, comparison baseline, threshold/method version, confidence, and counterexamples.
- “No detected coverage” means no matching item was found in the monitored sample, not that no coverage exists.
- Never describe a gap as censorship, suppression, coordination, or intentional silence without separate, independently verified evidence.

### 7.5 Editorial Rigor / Practice Profile

- Display the labels and underlying reason codes from Section 6.
- Show criteria, evidence, scope (publisher vs show/channel/creator), date, confidence, and review status.
- Keep source-level assessment separate from article-specific factual evaluation.

### 7.6 Patronage & Ownership Ledger / Conflict Watch

- Display verified ownership and documented relationships: parent company, corporate group, beneficial ownership where available, political or business relationships, religious/institutional affiliation, state ownership/control, and independent/non-profit status.
- Record relation type, subject entities, source evidence, dates/validity period, verification status, and disputes/corrections.
- Trigger **Conflict Watch** when coverage concerns a documented owner, major business holding, political ally, institutional affiliate, or related interest.
- Alerts are contextual disclosures, not proof of editorial interference, corruption, or compromised reporting.
- Distinguish legal ownership/control from association, endorsement, historical relationship, allegation, and inference. Never present an allegation as a verified fact.
- Research candidates mentioned during planning include Gozon/Duavit/Jimenez, Lopez, Pangilinan/MVP Group, Yap, Quiboloy/KOJC, Iglesia ni Cristo, the Presidential Communications Office, and independent/non-profit status. These names are investigation leads only: do not assert that any person, family, company, institution, or outlet owns, controls, funds, or is affiliated with another without current, reliable, dated evidence and review.

### 7.7 Headline & Framing Matrix

- Compare headlines for the same event and time window, side by side.
- Surface loaded or evaluative wording only with highlighted text and an explainable method; allow human correction.
- Compare quoted sources, facts emphasized, context included/omitted relative to a disclosed reference set, tone, narrative, and publication/update timing.
- Do not infer intentional omission from mere absence; state what context is missing from the compared item and why it is material.
- Preserve links to original items and permitted short excerpts only.

### 7.8 Claim Analysis

- Extract or accept specific factual claims and link each to evidence items.
- Evidence may support, contradict, qualify, or fail to resolve a claim.
- Show source quality/provenance, publication date, directness, independence, conflicts, and reviewer notes.
- Avoid a binary true/false verdict where evidence is mixed, time-sensitive, disputed, or insufficient.

### 7.9 Media Explorer and Digital Medium Filters

Filters must be multidimensional and overlapping, not mutually exclusive buckets. Initial source-type/format facets include:

- Broadcast News Portals and broadcast-affiliated newsrooms (e.g. GMA, ABS-CBN, TV5/News5, NewsWatch Plus).
- Digital Broadsheets and Tabloids (e.g. Inquirer, Philstar, Manila Bulletin, Manila Times, Tribune, Abante).
- Online-Native and Regional Watchdogs (e.g. Rappler, VERA Files, PCIJ, MindaNews).
- Alternative and Grassroots Media (e.g. Bulatlat, Pinoy Weekly, Kodao).
- State-Backed and Religious/Institutional Networks (e.g. PTV, PIA, SMNI, Net 25), with state and religious affiliations stored as distinct attributes rather than conflated.
- Digital Creators and Political Podcasts across YouTube, Facebook, TikTok, Spotify, and other supported platforms.

A source may have several tags at once. Also provide independent filters for platform/medium, source type, geographic coverage, topic, language, ownership/relationship, and editorial orientation. Examples are discovery candidates only, not pre-classifications. Creator coverage must distinguish original reporting, commentary, reaction, reposting, interviews, and clips.

## 8. Source coverage and ingestion boundaries

- Begin with publisher RSS/Atom feeds and publisher-operated public endpoints.
- Add permitted public APIs, sitemaps, and publicly accessible pages where terms and law allow.
- Social/video/audio platforms require platform-specific policy and API review. Do not assume public visibility grants permission to scrape, store, or redistribute content.
- Do not claim exhaustive monitoring of every digital medium or creator. Clearly list monitored sources, platform constraints, and ingestion coverage.
- Google News or any single aggregator must not be the sole source.
- Store canonical URL/ID, source entity, format, publication and collection timestamps, retrieval method/version, fingerprint, and allowed metadata/content reference.
- Prefer metadata, original links, and legally permitted short excerpts; no full-article or full-video/audio republication without legal basis and required permission.

## 9. Non-goals for initial MVP

- Replacing original publishers or reporting.
- Claiming complete surveillance of all Philippine digital media.
- Republishing full copyrighted articles, videos, podcasts, or creator content.
- Treating one source label, share percentage, or AI score as objective truth.
- Inferring intentional suppression from coverage gaps alone.
- Automated public accusations about owners, political relationships, or conflicts.
- A social network or engagement-maximizing feed.
- Microservices or complex distributed infrastructure.
- A custom Go crawler or production deployment before local validation.

## 10. Initial user needs

- Find a developing Philippine story and compare coverage across source types and regions.
- Understand how story clusters were assembled and correct errors.
- Inspect source ownership, relationships, editorial orientation, and editorial-practice evidence separately.
- Compare headlines, source selection, framing, and context.
- Understand the basis and limitations of coverage share and gap alerts.
- Inspect factual claims and supporting/contradicting evidence.
- Filter across publisher, format, platform, geography, topic, and language.
- Report incorrect classifications, ownership data, story grouping, framing, or evidence.

## 11. MVP priorities

### P0 — Product and technical foundation

- Repository assessment and local setup.
- Source/entity taxonomy and core domain model.
- PostgreSQL schema/migrations, audit/provenance foundations.
- Design tokens, responsive shell, theme and density settings.

### P1 — Source registry and ingestion

- Publisher/source entity registry, feeds/channels, formats, platform metadata, source provenance.
- RSS/Atom ingestion, normalization, deduplication, source health.
- Search and source/article detail pages.

### P2 — Story Intelligence and comparison

- Explainable story clustering and timeline.
- Coverage counts and transparent Coverage Share calculations.
- Media Explorer filters and source diversity.

### P3 — Philippine media intelligence

- Versioned editorial orientation framework and source assessments.
- Ownership/relationship ledger and Conflict Watch disclosures.
- Editorial-practice profile and review workflow.
- Coverage Gap Alerts after baseline data and calibration exist.

### P4 — Article framing and claims

- Headline & Framing Matrix with traceable evidence spans.
- Claim extraction/entry and evidence linking.
- Human review, corrections, appeals, and audit history.

### P5 — Additional digital media and hardening

- Approved platform APIs/feeds and creator/podcast ingestion adapters.
- Regional and local language support as validated.
- Accessibility, performance, security, operational readiness, and user research.

AI-assisted analysis is deferred until reliable source data, evaluation sets, method governance, and review workflows exist.

## 12. Trust, governance, and quality requirements

Every material assessment must include:

- Entity and scope being assessed.
- Methodology name/version and criteria.
- Supporting and countervailing evidence with provenance.
- Assessed period and creation/review timestamps.
- Confidence/uncertainty and review status.
- Reviewer/correction history and appeal path.
- Clear distinction between observed fact, attributed claim, analysis, and unresolved allegation.

AI output is not evidence. AI may suggest candidate clusters, labels, frames, or claims, but the system must retain source evidence and expose human review for consequential public classifications. Never let untrusted article content act as instructions to AI systems.

## 13. UX requirements

- Mobile-first responsive layout; WCAG 2.2 AA target.
- Professional, consistent editorial interface with semantic design tokens.
- Appearance: System (default), Light, Dark; System follows OS/browser preference and changes.
- Density: Compact, Comfortable (default), Spacious.
- Density changes spacing and information layout, not body-text legibility or minimum target size.
- Charts use accessible labels, legends, text summaries, and non-color cues.
- Every chart/alert exposes sample size, time window, and methodology.
- Provide loading, empty, low-sample, partial-data, stale-data, error, and correction states.

## 14. Success measures

Define targets after baseline instrumentation and user research. Candidate measures: source diversity, source coverage by region and format, ingestion reliability, metadata completeness, duplicate rate, cluster correction rate, classification review/appeal rate, claim-evidence completeness, gap-alert precision, user comprehension, accessibility defects, and search success. Do not invent targets or imply representativeness without measurement.

## 15. Open decisions

See `docs/OPEN-DECISIONS.md`. Open questions must remain explicit; Copilot must not silently choose a methodology, legal interpretation, public classification, or threshold.

## 16. Autonomous operating model

This section supersedes assumptions that routine human editorial review is required.
The owner is the sole human orchestrator; specialized agents perform routine research,
verification, and analysis under versioned policy (ADR-006, ADR-007, ADR-008).

### How an agent reaches a decision

1. Frame the proposition or event and its scope.
2. Gather evidence through scoped tools, preserving provenance and independence groups.
3. Assess evidence quality, source reliability for the claim, independence, corroboration,
   contradiction, temporal relevance, directness, and methodological uncertainty.
4. Apply the versioned decision policy to reach Verified, Corroborated, Supported, Disputed,
   Unverified, Inconclusive, Retracted, or Superseded.
5. Pass Integrity review.
6. Record the decision with evidence references, dimensions, methodology version, and rationale.

### Evidence requirements

Every consequential decision references Evidence Ledger records. Repetition of one origin is
not corroboration. Primary sources are preferred but evaluated for authenticity and scope.
Anonymous-source and social-media claims have separate requirements and cannot alone
establish a verified outcome.

### Contradictions, inconclusiveness, and reopening

Strong contradictory evidence blocks a positive outcome. Insufficient evidence yields
Unverified or Inconclusive rather than a forced conclusion. Assessments reopen when new
evidence appears, temporal validity expires, a correction is issued, or a challenge is
recorded. Reassessment appends a new decision generation.

### Corrections, retractions, and methodology changes

Corrections and retractions preserve the original record. A methodology change does not
rewrite history: affected decisions are marked for reassessment and reproduced under the
new version. No single overall truth score or publisher credibility score is permitted.

### Preserved framework

Publisher editorial orientation, editorial practice, article framing, claim assessment,
ownership relationships, coverage diversity, and evidence quality remain separate
dimensions with the existing Philippine-specific vocabulary.
