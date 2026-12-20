# UX/UI Design System — Iluminar

## 1. Design intent

The interface should feel coherent, professional, calm, editorial, and information-dense without becoming cluttered. Prioritize readability, source transparency, evidence inspection, and predictable navigation. The product must make analytical uncertainty and data limitations visible without overwhelming readers.

## 2. Application theme and brand palette

Use DaisyUI's built-in `light` and `dark` themes as the application color
system. Keep their default semantic colors intact and consume DaisyUI theme
variables for surfaces, text, controls, status, and focus states. Do not
redefine the built-in theme colors.

Iluminar's supplied brand artwork retains its original palette; these colors
are for identity assets, not the application's main interface theme. Source
palette: Color Hunt `19183B 708993 A1C2BD E7F2EF`.

| Token seed  | Hex       | Intended role          |
| ----------- | --------- | ---------------------- |
| Deep indigo | `#19183B` | Iluminar brand artwork |
| Blue-gray   | `#708993` | Iluminar brand artwork |
| Muted sage  | `#A1C2BD` | Iluminar brand artwork |
| Pale mint   | `#E7F2EF` | Iluminar brand artwork |

## 3. Semantic tokens

Define purpose-based tokens such as background, surface, raised surface, text, muted text, border, primary, secondary, accent, success, warning, danger, info, and focus. Components must consume semantic tokens, not scattered raw hex values.

## 4. Theme behavior

- **System** — default; follows `prefers-color-scheme` and responds to OS changes.
- **Light / Dark** — DaisyUI's default palettes and explicit persisted overrides.
- **Additional palettes** — Corporate, Nord, Silk, Business, Forest, Coffee,
  and Dracula; persisted in the browser and previewed with their DaisyUI color
  tokens in Settings.

Prevent theme flash where practical and avoid server-render/hydration mismatch.
Keep theme selection in Settings; the application header uses an accessible
icon button to switch directly between the effective light and dark themes.

## 5. Density behavior

- **Compact** — tighter spacing and higher information density.
- **Comfortable** — default balanced spacing.
- **Spacious** — more whitespace and component padding.

Density affects spacing, row height, card padding, and table layout—not body text legibility, focus visibility, or minimum interactive target sizes. Persist preference locally.
Provide density selection in Settings rather than the application header.

## 6. Information architecture and comparison UI

Primary navigation should make the product pillars discoverable: Story Intelligence, Media Landscape, Coverage Gaps, Media Explorer, and methodology/about. Story pages should prioritize event summary, timeline, coverage sample, comparison, gap explanation, ownership/conflict disclosures, claim evidence, and source links in a coherent hierarchy.

Source profiles must visually separate:

- Orientation category and evidence/date/scope.
- Editorial-practice profile and reason codes.
- Ownership/affiliation relationships and verification status.
- Source formats, platforms, geographic focus, and languages.

Never place all these dimensions into one combined score or badge. Provide plain-language explanations and direct links to evidence.

## 7. Coverage and analytical visualizations

- Coverage Share Meter must show numerator/denominator, sample size, unique source count, time window, unclassified share, and methodology.
- Coverage Gap Alerts must explain comparison segments, baseline, sample limitations, and why the alert fired. Avoid alarmist wording.
- Framing Matrix must align comparable items and preserve original headline, publisher, timestamp, and source link.
- Conflict Watch must name the specific documented relationship and clearly state that it is a disclosure, not proof of interference.
- Use text labels, legends, patterns/icons, and summaries; never communicate status by color alone.
- Do not imply unsupported precision or nationwide representativeness.

## 8. Components and interaction

Reusable buttons, inputs, cards, badges, tabs, tables, dialogs, menus, alerts, skeletons, empty/partial/low-sample/stale/error states. Use labels carefully: a badge must not turn an uncertain analysis into a definitive verdict. Provide accessible descriptions and evidence drill-downs.

## 9. Accessibility and quality

Target WCAG 2.2 AA. Check contrast, keyboard navigation, focus order, accessible names, form errors, zoom/reflow, reduced motion, and screen-reader announcements. Test all theme/density combinations on mobile and desktop.

## 10. Acceptance criteria

- System follows OS preference on first visit; Light/Dark overrides persist.
- Density selection persists and remains legible.
- All comparison charts expose a text equivalent and calculation context.
- Orientation, rigor, ownership, framing, and claim status remain distinct.
- Uncertainty, unclassified, low-sample, and stale-data states are visible.
- No critical contrast failure; no color-only status.
- Layout remains usable at narrow viewports and zoom.

## Owner operations dashboard

The owner-facing operations view supports autonomous operation without per-decision
approval. It shows agent status, active investigations, task queues, completed and failed
tasks, evidence activity, claim assessments, unresolved contradictions, source
intelligence updates, decision history, evaluation results, model usage and cost, quota,
security events, agent failures, and reopened assessments.

Every decision must be inspectable: the agent, task, model and methodology versions, the
evidence used, the dimensions, the rationale, and any later correction. Internal AI
assessments are visually distinct from publicly displayed conclusions. Controls are
pause, resume, constrain, and escalate, not approve-every-item.

Accessibility, responsive behavior, theme and density support follow the existing design
system.
