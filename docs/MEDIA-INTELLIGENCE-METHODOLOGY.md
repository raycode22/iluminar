# Philippine Media Intelligence Methodology

## 1. Purpose and status

This document defines Iluminar's original local analytical framework. It is a methodology baseline for product design and evaluation, not a completed empirical classification of Philippine media. No named source in this document is pre-classified merely because it appears as an example.

The framework is inspired by cross-source story comparison, but its categories, measures, and terminology are developed for Philippine media conditions. It must not default to Western Left / Center / Right labels.

## 2. Units of analysis

Keep these entities distinct:

- **Organization/publisher:** legal or operating media organization.
- **Editorial brand/newsroom:** a public-facing newsroom or brand that may be owned by an organization.
- **Program/show/podcast:** a distinct editorial product that may have its own host, editorial practice, and orientation.
- **Creator/channel/account:** an individual or group publishing under a platform identity.
- **Feed/platform endpoint:** the technical distribution source (RSS, website, YouTube channel, podcast feed, public API, etc.).
- **Article/content item:** one specific publication, episode, video, post, clip, or livestream record.

Do not automatically inherit one entity's classification to another. Represent parent-child and affiliation relationships explicitly.

## 3. Analytical dimensions and product layers

Iluminar analyzes Philippine media through distinct, related dimensions. These dimensions must remain separately represented and must not be collapsed into a single political-bias score:

1. **Political alignment:** documented relationships or recurring alignment with political parties, coalitions, administrations, opposition groups, political factions, or organized movements. Treat this as evidence-based and time-bounded; distinguish formal affiliation from observed editorial tendency.
2. **Institutional orientation:** recurring treatment of government institutions, the judiciary, military and security institutions, business, civil society, and other centers of power. Record the institution and issue context rather than assuming one universal stance.
3. **Editorial perspective:** recurring editorial priorities, newsroom practices, declared mission, and patterns in what is emphasized or scrutinized.
4. **Ownership and interests:** legal ownership, parent-company and beneficial-ownership information where available, control, funding, business interests, and documented institutional or political relationships. Keep verified facts distinct from allegations and inference.
5. **Issue-based perspective:** source-specific positions or patterns on labor, economics, foreign policy, human rights, environment, religion, public health, education, and other Philippine-relevant issues. A source may vary by issue.
6. **Geographic perspective:** national, regional, provincial, city/municipal, community, and diaspora focus, including whose experiences and locations are represented.
7. **Coverage diversity:** which monitored sources cover an event or issue, which do not appear in the observed sample, and the relative volume and diversity of observed coverage. Disclose monitoring scope and never infer intent from absence.
8. **Article framing:** the specific wording, headline, sources quoted, facts emphasized, context included or absent, tone, and narrative of an individual content item. Article framing does not automatically define the publisher.

These dimensions inform three connected but analytically separate product layers:

- **Media Landscape:** source/entity profiles, ownership and institutional relationships, editorial orientation, issue-specific tendencies, geographic focus, and editorial-practice evidence.
- **Coverage Comparison:** story clustering, coverage distribution, coverage-gap detection, source diversity, and article-level headline/framing comparison across the observed Philippine media sample.
- **Claim Analysis:** specific factual claims linked to supporting, contradicting, qualifying, or inconclusive evidence, with provenance and review status.

The layers may share evidence and source records, but they must not share a single score or imply that political orientation determines rigor, framing, or factual accuracy.

## 4. Five-category Philippine editorial-orientation vocabulary

Use the five umbrella labels as a descriptive taxonomy:

1. **Grassroots / Progressive Left** — recurring labor, peasant, human-rights, social-justice, and systemic-reform advocacy.
2. **Opposition / Administration-Critical** — recurring watchdog and governance-accountability focus or critical coverage of the sitting administration/governing coalition. Administration-relative and time-bound.
3. **Institutional / Corporate Center** — broad-audience commercial/institutional newsroom practices and mainstream straight-news/business coverage. “Center” is a descriptive shorthand, not a claim of neutrality.
4. **Establishment / Pro-Administration** — recurring deference/alignment toward sitting administration narratives, officials, or established power structures. Requires a pattern, not isolated access or favorable coverage.
5. **Populist / Factional-Partisan** — recurring alignment with a political faction, dynasty, regional power base, or organized ideological/religious movement; distinguish commentary from reporting.

### Mandatory guardrails

- These are umbrella categories, not a universal left-right line, moral ranking, credibility ranking, or truth score.
- A source may be mixed, issue-dependent, historically changing, or insufficiently documented. Support `Mixed / Issue-Dependent`, `Unclassified`, `Insufficient Evidence`, and `Under Review` states.
- An administration-critical source is not necessarily progressive; a commercial newsroom is not automatically neutral; a state or religious affiliation does not by itself establish editorial alignment.
- The sitting administration and coalitions change. Store the relevant political period and effective dates; do not rewrite historical assessments as if they described the present.
- Assess publisher, program, creator, and individual channel at the correct scope. Do not transfer classifications based solely on ownership, association, or platform.
- Use multiple examples across time and topics. A single article, guest, headline, endorsement, or quote is insufficient.

### Assessment record

Every orientation assessment should store:

- Subject entity and scope.
- Primary category or explicit unclassified/mixed state.
- Optional issue-specific tendencies and secondary descriptors.
- Assessment period and effective dates.
- Methodology version and criterion-level rationale.
- Evidence and counterevidence references.
- Confidence/uncertainty and limitations.
- Human review state, reviewer action, appeal/correction history.

Do not use a single model-generated probability as the public category. Agents may nominate evidence or a draft assessment, but a consequential public label requires the documented decision policy, independent evidence groups, and Integrity review. Owner escalation applies to restricted or adverse decisions.

## 5. Editorial practice profile (not political orientation)

The proposed public labels are retained as concise profile descriptors, but they are not a single ordinal scale because they describe different things:

- **Verified Rigorous:** well-documented and consistently demonstrated sourcing, verification, corrections, transparency, and separation of news and opinion.
- **Standard Editorial:** identifiable baseline editorial controls and sourcing/correction practices, with uneven or less comprehensive public documentation.
- **Opinion-Heavy:** output mix contains substantial commentary, advocacy, analysis, or personality-led opinion. This is a format/editorial-mix descriptor, not a finding that the source is inaccurate.
- **Unverified / Partisan:** may be shown only with explicit reason codes. “Unverified” requires evidence of materially weak verification/transparency; “Partisan” describes sustained advocacy/alignment not clearly separated from reporting. One does not automatically prove the other.
- **Insufficient Evidence:** use when there is not enough evidence to assess.

The data model must keep at least three underlying dimensions separate: verification/transparency practices; separation of reporting from opinion; and advocacy/partisanship indicators. A rigorous source can be partisan; an opinion-heavy show can cite facts accurately. Do not infer reliability solely from political orientation, institutional prestige, IFCN membership, or lack thereof. IFCN status is relevant only to applicable fact-checking organizations and is one criterion among others.

## 6. Digital medium and source taxonomy

Use overlapping facets rather than mutually exclusive classes. Recommended facets:

- **Platform/format:** website, broadcast portal, television/radio program, podcast/audio, YouTube video, livestream, Facebook page/post, TikTok video, Instagram, newsletter, public messaging channel, or other supported format.
- **Source type:** broadcast-affiliated newsroom, digital broadsheet, tabloid, online-native newsroom, regional/local publisher, watchdog/non-profit, grassroots/alternative media, state media/information agency, religious/institutional network, creator/commentator, podcast/show, or independent journalist.
- **Geographic focus:** national, regional, provincial, city/municipal, community, diaspora, or multiple.
- **Language:** Filipino, English, Cebuano, Ilocano, Hiligaynon, Waray, other Philippine languages, multilingual, or unknown.
- **Content mode:** original reporting, editorial, analysis, opinion, interview, explainer, reaction/commentary, repost/aggregation, clip/highlight, livestream, or mixed.
- **Ownership/affiliation:** separate structured relationship data, not inferred from source type.

A source may belong to several categories. State-backed and religiously backed must be separate attributes; neither is itself proof of political bias or poor rigor. Creator analysis must distinguish original reporting from reaction, reposting, and commentary.

Source roles are also separate from source type and orientation. Supported roles include news publisher, broadcast/radio newsroom, regional/local publisher, government communications or official information agency, investigative organization, fact-checker, media watchdog, alternative/grassroots media, aggregator, international organization, diaspora publication, and other/unclassified. Directory-derived role suggestions remain unreviewed and must not be presented as confirmed classifications.

Content roles distinguish journalism/reporting from government announcements, official data releases, weather/disaster advisories, regulatory documents, fact-checks, monitoring reports, commentary, and aggregated/re-published content. Primary-information records and aggregated content are not independent newsroom coverage. A coverage calculation must disclose its eligibility rule and excluded items. A government release and independent reporting about that release are distinct records.

Examples supplied during planning—GMA, ABS-CBN, TV5/News5, NewsWatch Plus, Inquirer, Philstar, Manila Bulletin, Manila Times, Daily Tribune, Abante, Rappler, VERA Files, PCIJ, MindaNews, Bulatlat, Pinoy Weekly, Kodao, PTV, PIA, SMNI, Net 25, and named ownership groups—are research candidates only. Do not publish labels or ownership assertions until individually verified with dated sources and reviewed methodology.

## 7. Coverage Share Meter

### What it measures

Coverage share describes the distribution of Iluminar's observed eligible content items for a specific story cluster, selected time window, source set, and filter state. It does not measure total national coverage, audience share, reach, influence, editorial importance, or public opinion.

### Three-bucket display

For a simple high-level view, use:

1. **Grassroots / Watchdog & Administration-Critical** = Grassroots / Progressive Left + Opposition / Administration-Critical.
2. **Institutional / Corporate Center** = Institutional / Corporate Center.
3. **Establishment / Factional** = Establishment / Pro-Administration + Populist / Factional-Partisan.

The first bucket intentionally replaces the potentially misleading shorthand “Progressive / Watchdog”: watchdog and administration-critical coverage is not necessarily progressive. Always allow drill-down to the five umbrella categories and individual sources. Unclassified items must be displayed separately, not silently dropped or forced into a bucket.

### Calculation and disclosure

- Default count: eligible unique content items after documented deduplication, not raw feed records.
- Show numerator, denominator, unique source count, category coverage completeness, time window, and sample size.
- Provide a separate unique-publisher view so a high-output publisher does not appear equivalent to many independent publishers.
- Do not weight by audience/reach unless reliable, comparable, independently sourced reach data is available and separately explained.
- Show counts instead of percentages when sample size, source diversity, or classification coverage is too low for a meaningful percentage. Thresholds must be calibrated and documented, not invented.
- Show category unknown/unclassified coverage and missing monitored sources.
- Make filters and denominator behavior explicit; percentages must sum consistently within the stated denominator.
- Count only eligible journalism/reporting from reviewed newsroom roles in an independent-newsroom measure. Keep government communications, official information, state-broadcaster, aggregator, and primary-information material distinguishable and disclose exclusions; a role suggested from a directory record is not a reviewed role.

## 8. Coverage Gap Alerts

### Alert types

- **Establishment Coverage Gap:** comparatively limited observed coverage from establishment/factional sources relative to substantial coverage among grassroots/watchdog or administration-critical sources.
- **Mainstream Coverage Gap:** comparatively limited observed coverage from major national institutional/commercial sources relative to substantial coverage among regional, alternative, grassroots, or creator sources.
- **Cross-Spectrum Coverage Gap:** strong observed attention in one or more segments and materially lower attention across several other monitored segments.

### Required safeguards

- Define the story cluster, comparison segments, baseline, time window, minimum evidence, threshold, and method version.
- Account for source availability, publication cadence, duplicate content, geography, event relevance, and category uncertainty.
- Distinguish zero detected results from proof that no coverage exists.
- Do not infer suppression, censorship, coordination, political motive, or editorial intent from a gap alone.
- Show examples on both sides and link to the source items.
- Mark alerts provisional when the sample is incomplete or clustering confidence is low.
- Calibrate precision/recall against reviewed examples before public rollout; do not invent thresholds or claim statistical significance without a valid method.

## 9. Patronage & Ownership Ledger

Model relationships as dated, sourced edges between entities. Relationship types may include:

- Legal ownership, parent/subsidiary, beneficial ownership (only where documented), controlling interest, board/management role.
- Corporate group or business interest.
- Political party, campaign, public official, dynasty, faction, or documented political relationship.
- Religious organization or institutional affiliation.
- State ownership, funding, control, or official agency relationship.
- Non-profit/independent status where verified.
- Historical, disputed, alleged, or unverified association.

Every relationship must record source evidence, source type, dates/effective period, verification status, confidence, last reviewed date, and correction/dispute state. Separate verified legal facts from attributed claims, allegations, and analysis. Do not infer beneficial ownership from surname, friendship, guest appearances, or shared political positions.

Research leads named during planning include Gozon/Duavit/Jimenez, Lopez, Pangilinan/MVP Group, Yap, Quiboloy/KOJC, Iglesia ni Cristo, the Presidential Communications Office, and independent/non-profit status. These are not pre-established ownership or affiliation findings. Each proposed relationship must be independently verified from current, reliable, dated sources; distinguish individuals, families, corporations, religious organizations, political actors, and state agencies as separate entities. Do not infer a relationship from shared surnames, appearances, public proximity, or unsupported online claims.

### Conflict Watch

Trigger a contextual disclosure when an article or content item concerns a documented owner, major business holding, political ally, institutional affiliate, or related interest. Explain the specific relationship and evidence. The alert is not proof of interference, corruption, bias, or compromised reporting. Support false-positive correction and dispute review.

## 10. Headline & Framing Matrix

Compare items only after story matching has adequate confidence. Show:

- Original headline, source, content type, publication/update time, and link.
- Exact highlighted language with method and rationale for evaluative/loaded wording detection.
- Quoted sources and institutional voices represented.
- Facts and context emphasized, de-emphasized, or absent relative to a disclosed comparison reference.
- Tone and narrative descriptors with evidence spans and uncertainty.
- Corrections and material updates.

“Missing context” must identify the context, why it matters, and the reference evidence. Do not equate a difference in emphasis with factual error or intentional deception. Human correction must be possible.

## 11. Claim and evidence assessment

Evidence relationships: supports, contradicts, qualifies, or does not resolve. Assess source provenance, directness, independence, date, expertise where relevant, conflicts, and whether evidence is primary or secondary. Preserve contradictory evidence and uncertainty. AI-generated summaries are not evidence. Do not force a true/false result when evidence is mixed, disputed, time-sensitive, or insufficient.

## 11. Provenance, versioning, review, and appeal

Every public-facing analytical artifact—orientation, practice profile, framing assessment, coverage gap, conflict alert, and claim assessment—must be versioned and traceable. Preserve the exact method/version, evidence references, assessment scope, timestamps, confidence, review status, reviewer rationale, and prior revisions. Provide a clear report/correction/appeal path and an auditable resolution record.

## 12. Evaluation and launch gates

Before public launch of any analytical module:

- Build a human-reviewed Philippine source/content evaluation set with geographic, language, format, and political diversity.
- Define inclusion/exclusion rules and inter-reviewer disagreement handling.
- Measure classification agreement, false positives, false negatives, and uncertainty calibration.
- Test for systematic undercoverage of regional, minority-language, independent, and low-resource sources.
- Review legal/reputational risks of ownership and political relationship disclosures.
- Validate alert precision and framing annotation quality against human-reviewed cases.
- Publish methodology, limitations, corrections, and assessment dates.

Do not claim nationwide representativeness until sampling and coverage evidence support it.

## 13. Autonomous assessment workflow

Routine assessments are performed by evaluated agents under the autonomy policy, with
owner governance rather than per-decision human approval. The evidence standard in this
document remains unchanged:

- Orientation, editorial practice, article framing, claim assessment, ownership, and
  coverage diversity remain separate.
- Every assessment retains scope, period, evidence and counterevidence, methodology
  version, uncertainty, and revision history.
- Uncertain, mixed, insufficient-evidence, disputed, retracted, and superseded states
  are preserved.
- Adverse conclusions about identifiable people or organizations require the documented
  evidence and escalation thresholds.

See `docs/AI/DECISION-POLICY.md` and `docs/AI/AUTONOMY-POLICY.md`.
