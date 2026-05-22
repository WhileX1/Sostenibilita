# ESG Scoring

The Strategy / Rating ESG / Reporting CSRD windows together implement a **three-layer materiality-weighted scoring** model:

1. **Per-metric rating** — inside each metric's editor, the user writes a small DSL formula that computes *components* on their natural scale (fractions, kWh/€, true/false, …), then weights those components with sliders and assigns each a `[min, max]` *judgement range*. The rating is a 0–100 number: each component is normalized via its range, optionally inverted by the formula's `+`/`−` sign, then averaged with the slider weights as positive shares.
2. **Materiality across metrics** — the Strategy window weights how much each scored metric matters for the user's organisation. Same Strategy-style sliders, normalized to shares.
3. **Aggregated ESG rating** — the Rating ESG window combines every per-metric rating with the materiality weights into the overall ESG score and the three area sub-scores.

Each metric is **user-programmable**: the DSL formula transforms raw inputs into components; ranges declare "what counts as good vs. bad" for each component on its native scale; sliders weight components into the rating. The 17 scored windows — covering every topical VSME disclosure (B3-B11 Basic Module + C3-C9 Comprehensive Module) and aligned with the ESRS chapters they map onto — render through the same generic [`MetricEditor`](../../components/metricEditor/MetricEditor.tsx). Three more entries (the General-information disclosures) render via a parallel shell:

- The three **General-information disclosures** (B1 Company Profile, B2 Sustainability Policies, C1 Business Strategy) render via the [`GuidedDisclosure`](../../components/guidedDisclosure/GuidedDisclosure.tsx) shell — section-based form layout, no formula DSL, no slider weights. Captured via the same `MetricConfig` records, but with `disclosure: true` on the registry entry so they're excluded from the rating machinery.
- Every metric also carries a metric-level `documents` list rendered by the shared [`DocumentDropZone`](../../components/documentDropZone/DocumentDropZone.tsx) widget — a single drag-and-drop area that accepts multiple files per metric, replacing the per-input attachment paperclips that earlier versions carried.

## Shared facts

Some values — total employees, turnover, balance sheet, country of operations — are *facts about the undertaking*, not per-metric measurements. They live on the **B1 Company Profile** record (the canonical "fact source") and are merged into every other metric's formula scope automatically. A scored metric whose formula references `total_employees` resolves it transparently from B1, without a local input or a manual link.

The fact source is declared on the registry entry:

```ts
"general/company-profile": {
  id: "general/company-profile",
  // …
  factSource: ["total_employees", "revenue_eur", "balance_sheet_eur", "country"],
}
```

At evaluation time, `evaluate(program, inputs, facts)` seeds the formula's scope with `facts` first, then layers `inputs` on top — a local input of the same name still wins (it's the metric's right to override a fact for an edge-case assessment), but every scored seed today simply omits the duplicates and lets the fact flow in. The helper `getFacts(metricsById)` in [`scoring/config.ts`](../../lib/scoring/config.ts) walks every entry with a `factSource` declaration and collects the current values into a flat name → value map; `MetricEditor`, `RatingEsg`, and `ReportingCsrd` each call it once per render and thread the result through. The editor renders the consumed facts as a "Linked facts · from Company Profile" chip strip above the local inputs, so the user sees which values are coming in from elsewhere and which are theirs to edit.

### Materiality switch

Every scored metric carries an `isMaterial: boolean` flag. The CSRD framework treats every ESRS topic as "must be addressed" — the user either does the assessment or explicitly declares it not material; silence is not an option in a real statement, and we mirror that discipline here. When a metric is flagged not material:

- The metric editor hides inputs / formula / sliders behind a callout panel that records the user's free-form rationale (`notMaterialReason`).
- `computeMetricRating` returns `null` so the metric drops out of every aggregate (numerator AND denominator) — non-material doesn't count as a 0/100 score.
- Strategy renders the metric's slider greyed out (still navigable, doesn't dilute the share computation).
- Reporting CSRD lists the metric under "Topics not assessed" with the user's reason instead of in the per-area sections.

Two scored metrics ship with `isMaterial: false` by default — Pollution (B4 / ESRS E2) and Biodiversity (B5 / ESRS E4) — each with a default reason calibrated for the Italian light-manufacturing SME profile. They still ship with a *full* editor body (inputs, formula, ranges, values), so flipping the materiality toggle on lands the user on a populated assessment they can adjust — never on a blank form.

The three **General-information disclosures** (B1/B2/C1) deliberately *do not* expose the materiality toggle in their editor. They describe the undertaking itself (legal form, NACE code, governance policies, business model) — an organisation can't sensibly declare itself "not material" on its own identification, so the panel that used to wrap the GuidedDisclosure was retired. The `isMaterial` field is still on their `MetricConfig` for schema uniformity; the persist sanitizer forces it back to `true` on load for any metric flagged `disclosure: true` so a legacy blob that had it flipped off doesn't make the disclosure disappear from the report.

## Pieces

| Layer             | Role                                                                                                       | Lives in                                                                                                                       |
| ----------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Scoring config    | Scored metrics list + disclosure metrics list + `INFORMATION_METRICS` union + `getFacts(metricsById)` helper + materiality weight cap. Pure data, no React, no Redux. | [`web/lib/scoring/config.ts`](../../lib/scoring/config.ts)                                                                     |
| Esg slice         | Per-metric materiality weight (0–10 integer) used by Strategy.                                              | [`web/store/slices/esgSlice.ts`](../../store/slices/esgSlice.ts)                                                               |
| Metrics slice     | Per-metric editable config: list of `InputDefinition`s, formula source, current values, *per-variable component weights*, *per-variable judgement ranges*, optional narrative, optional `documents[]`. | [`web/store/slices/metricsSlice.ts`](../../store/slices/metricsSlice.ts)                                                       |
| Formula DSL       | Tokenizer / parser / evaluator / syntax-highlight tokenizer / autocomplete helper / score-vars extractor. `evaluate(program, inputs, facts)` accepts a third "facts" argument so Company Profile values flow into scope without local duplication. | [`web/lib/formula/`](../../lib/formula/) — see [`formula-dsl.md`](formula-dsl.md) for the language reference                   |
| Guided sections   | Section layout for the three VSME B1/B2/C1 disclosures — declares which inputs group under which subheading and the helper text (VSME §-references) shown alongside. Decoupled from the slice so a layout redesign doesn't touch persisted data. | [`web/lib/guided/sections.ts`](../../lib/guided/sections.ts)                                                                   |
| Strategy UI       | Per-metric materiality slider + live-normalised share %. Where cross-metric weights are edited.            | [`web/components/pages/objective/Strategy.tsx`](../../components/pages/objective/Strategy.tsx)                                 |
| Rating runner     | Pure functions that turn a `MetricConfig` into a 0..100 rating (`computeMetricRating(config, facts)`) or, given an already-evaluated formula, derive the rating from its scope (`ratingFromEval`). Shared by the editor and the aggregator. | [`web/lib/scoring/rating.ts`](../../lib/scoring/rating.ts)                                                                   |
| Rating ESG UI     | Read-only aggregator. Shows the materiality-weighted overall ESG score, three area sub-scores, and a per-metric breakdown (rating bar + share %). Excludes Objective and General areas. Has no editable controls of its own — it links back to Strategy for materiality. | [`web/components/pages/objective/RatingEsg.tsx`](../../components/pages/objective/RatingEsg.tsx)                              |
| Reporting CSRD UI | Read-only "document" view. VSME/ESRS-tagged sustainability statement with executive summary, general-information block (B1/B2/C1), materiality matrix, per-metric sections (inputs + formula + components + narrative), supporting-documents annex, disclaimer. Print-to-PDF via the browser. | [`web/components/pages/objective/ReportingCsrd.tsx`](../../components/pages/objective/ReportingCsrd.tsx)                      |
| Metric editor     | Generic per-metric editor (inputs table + syntax-highlighted formula textarea + components-and-sliders section + linked-facts strip + live preview + metric-level documents drop zone). Parameterised on `metricId` + `title`; the per-page wrappers under `web/components/pages/<area>/` just plug in the registry id and the title.    | [`web/components/metricEditor/MetricEditor.tsx`](../../components/metricEditor/MetricEditor.tsx) (generic), per-page wrappers like [`EnergyConsumption.tsx`](../../components/pages/environmental/EnergyConsumption.tsx) and [`Co2Emissions.tsx`](../../components/pages/environmental/Co2Emissions.tsx)       |
| Guided disclosure | Parallel editor shell for VSME B1/B2/C1 — section-based form layout, no formula DSL, no slider weights, narrative-first. Reuses the metrics slice and the shared `DocumentDropZone`. | [`web/components/guidedDisclosure/GuidedDisclosure.tsx`](../../components/guidedDisclosure/GuidedDisclosure.tsx), wrappers in [`web/components/pages/general/`](../../components/pages/general/) |
| Document drop zone | Shared widget: drag-and-drop area + multi-file picker + list of attached files with × to remove. Rendered by both the MetricEditor and the GuidedDisclosure so the attachment UX is uniform across the app. | [`web/components/documentDropZone/DocumentDropZone.tsx`](../../components/documentDropZone/DocumentDropZone.tsx)              |

## Which metrics are scored

Each registry entry that contributes to the ESG score is flagged with `scored: true`. The E/S/G windows (the 17 scored disclosures covering B3-B11 and C3-C9) are flagged; the **Objective** windows (Reporting CSRD, Rating ESG, Strategy) are not — they're *outputs* and *configuration of the system itself*. The **General** windows (B1 Company Profile, B2 Sustainability Policies, C1 Business Strategy) carry `disclosure: true` instead — they're persisted via the metrics slice and printed in the report, but they don't produce a 0–100 rating, so they're excluded from the materiality-weighted aggregate. Each scored entry also carries an `esrs: { code, topic }` block and a `vsme: { code, module }` block so both anchors are defined once in the registry and consumed by Reporting CSRD without a separate mapping table.

```ts
export const SCORED_METRICS: WindowDefinition[] = WINDOW_DEFINITIONS.filter(
  (w) => w.scored === true,
);

export const DISCLOSURE_METRICS: WindowDefinition[] = WINDOW_DEFINITIONS.filter(
  (w) => w.disclosure === true,
);

// Union — everything that needs a MetricConfig record in the slice.
export const INFORMATION_METRICS: WindowDefinition[] = [
  ...SCORED_METRICS,
  ...DISCLOSURE_METRICS,
];
```

The flags are explicit on purpose: a future Objective window could opt into scoring by setting `scored: true` on its registry entry, or into the report by setting `disclosure: true`, without needing to move it between areas (areas are a UI grouping for the Start menu, not a scoring concept). A definition sets one flag or the other, never both — a metric can't simultaneously be a 0..100 rating and a disclosure-only narrative.

## Materiality weights (Strategy)

Every scored metric has an integer weight in `[0, MAX_WEIGHT]` where `MAX_WEIGHT = 10`. The default is the **midpoint** (5/10), so every metric counts equally on first load and the user moves sliders up or down to express which metrics matter more or less for their organisation.

### Why midpoint, not max

Max would also produce an "all equal" baseline — but a max baseline only allows the user to *down-weight* a metric (sliders only move down). Midpoint preserves both directions, which matches the mental model of "raise the ones that matter, lower the ones that don't".

### Why a flat 0–10, not per-metric maxes

A draft of this design had per-metric max weights tuned to typical ESG materiality (CO₂ at 30, water at 8, etc.). Rejected: it bakes a single sector's materiality into the system, when materiality varies by industry. The flat 0–10 is *sector-agnostic*; the user expresses materiality themselves by moving the sliders.

## Per-metric scoring (components + sliders)

Inside a single metric's editor, the formula DSL's `score = …` line is read as a **declaration of the metric's components**, not as the rating's literal computation. The editor walks the AST of `score = …` and extracts each referenced identifier — every one becomes a slider row below the formula, with its own weight, range, and resulting share %.

### Components

A component is any identifier referenced in the right-hand side of `score = …`. It can be:

- a **computed variable** the formula assigns (`renewable_share = renewable_total / kwh_total`, where both sides are themselves computed from the four B3 §29 cells), or
- an **input** referenced directly (`iso_50001`, a boolean — coerces to 0/1 in the rating like it does in the DSL's arithmetic).

The formula is the *components factory*: it transforms raw inputs into intermediate values on whatever native scale makes sense (a fraction, a kWh/€ ratio, a yes/no flag). It does **not** need to produce 0–100 sub-scores; the range does that work.

### Ranges

Every component carries a `{ min, max }` declared by the user — the *judgement scale* mapping the variable's native value onto 0..100:

- `(raw - min) / (max - min) * 100`, then clamped to `[0, 100]` so out-of-range values saturate at the boundary.
- `min` and `max` are **auto-swapped** if the user types them inverted: the lower number is always the 0% endpoint, the higher is the 100%. Direction is *not* encoded in range order — it lives in the formula's sign.
- A degenerate range (`min === max`) becomes a step function: anything at-or-above the value reads as 100%, anything below as 0%.

### Direction

The sign in front of each component in `score = …` flags whether higher-is-better (`+`) or lower-is-better (`−`):

```
score = renewable_share + reduction - energy_intensity
```

Components flagged `−` get their normalized contribution inverted (`100 - normalized`) before averaging — so "lower intensity is better" reads as a higher rating contribution without breaking the weighted-average bound to 0..100. The slider section shows a `−` prefix next to the component name as a visual reminder.

### Score expression shape

The sign extraction works on `+`, `−`, unary `−`, and parens added/subtracted (`a + b - (c + d)` flattens to `[+a, +b, -c, -d]`). Anything outside that shape — `*`, `/`, function calls, percent — falls back to **"all components positive"**: the rating is still computed, but every referenced identifier contributes additively regardless of how the formula combines them. The convention to communicate to users (and that the help panel does communicate) is:

> Move complex math into intermediate computed variables; keep the final `score = …` a clean sum.

If `score = …` references no variables (e.g. `score = 50`), the rating falls back to the formula's clamped literal value — simple constants still produce a usable number.

### Component weights

Each component has a slider in the section below the formula, raw weight `0..MAX_WEIGHT`, default *midpoint* (5/10) — same convention as Strategy. The shares are normalized over the visible components (`weight_i / Σweights`), so orphan weights for variables no longer in the formula don't dilute the total. Rating:

```
share_i = w_i / Σw_j
norm_i  = clamp(0..100, (raw_i − range.min) / (range.max − range.min) × 100)
if sign_i == −1: norm_i = 100 − norm_i
rating  = clamp(0..100, Σ share_i × norm_i)
```

The clamp at the end is a safety net for the corner cases (out-of-range raw values combined with negative-sign inversion can push the average outside [0, 100] if the user mis-sets a range; a real ESG context expects 0–100 ratings).

## State shape

```ts
interface EsgState {
  // Cross-metric materiality. Integer in [0, MAX_WEIGHT], default
  // midpoint, set by Strategy's sliders.
  weights: Record<string, number>;
}

interface InputDefinition {
  name: string;        // identifier the formula reads
  type: "number" | "boolean" | "string";
  label?: string;      // human-facing display label
  required?: boolean;  // VSME Basic-Module disclosure — editor shows a red asterisk
  nonNegative?: boolean; // numeric clamp at the slice boundary (m³, kWh, hours, …)
}

interface MetricConfig {
  isMaterial: boolean;
  notMaterialReason?: string;
  // User-defined input variables that the formula reads. Shared
  // facts (total_employees, revenue_eur, …) are NOT inputs — they
  // flow in via the evaluator's facts parameter from B1.
  inputs: InputDefinition[];
  // The DSL source the user types in the editor. May omit `score = …`
  // entirely — disclosure-only metrics (and any scored metric the
  // user is mid-editing) evaluate cleanly with `score: null`.
  formula: string;
  // Current values keyed by input name. Always in lockstep with
  // `inputs` (the addInput / removeInput reducers maintain this
  // invariant).
  values: Record<string, Value>;
  // Per-component slider weights for the rating computation. Keys
  // are identifiers referenced in `score = …`. Stale keys are kept
  // so a temporary formula edit doesn't wipe out user choices.
  weights: Record<string, number>;
  // Per-component judgement ranges. Keys mirror `weights`. Missing
  // entries default to `{ min: 0, max: 100 }` (the identity for
  // already-normalized 0..100 components).
  ranges: Record<string, { min: number; max: number }>;
  // Free-form PAT narrative shown under the metric in Reporting CSRD.
  // For B1/B2/C1 it carries the substance of the disclosure (paragraph
  // breaks preserved); for scored metrics it's a side note explaining
  // data provenance / actions taken.
  narrative?: string;
  // Metric-level supporting documents — a flat list of FileRefs the
  // DocumentDropZone widget renders. Replaced the v5-and-earlier per-
  // input `attachment` field; one bilancio backs several inputs at
  // once, so the evidence is shaped to the metric, not to a single
  // value. The bytes live in IndexedDB keyed by `id`.
  documents?: FileRef[];
  // Structured list-shaped disclosure data. Keys are the schema names
  // declared in `lib/guided/tables.ts` (today only B1 uses them:
  // `sites`, `subsidiaries`, `certifications`); each value is the rows
  // in display order. Only data crosses the persistence boundary —
  // the schemas (columns, types, labels) are code, not state.
  tables?: Record<string, Record<string, Value>[]>;
}
```

`MetricConfig` per-id lives in the metrics slice's `byId` map. Defaults are seeded by `defaultMetricsState()`, which iterates `INFORMATION_METRICS` (scored + disclosure) and assigns either the metric's factory seed or an empty config (the fallback for any future entry without a seed). The 20 scored seeds cover the VSME B3-B11 / C3-C9 disclosures; the 3 disclosure seeds (B1/B2/C1) pre-fill identification data and a default narrative the user can edit.

Materiality `EsgState.weights` defaults are seeded at module load by `defaultWeights()`, which assigns `Math.round(MAX_WEIGHT / 2)` to each scored id.

## Reducer actions

### Esg slice

| Action                              | Effect                                                                                        |
| ----------------------------------- | --------------------------------------------------------------------------------------------- |
| `setWeight({ id, weight })`         | Set `weights[id]` to the value, rounded and clamped to `[0, MAX_WEIGHT]`. No-op if the id isn't a known metric. |
| `resetWeights()`                    | Re-seed every weight to the midpoint default.                                                 |

### Metrics slice

| Action                                          | Effect                                                                                        |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `addInput({ metricId, input })`                 | Push a new input definition; reject duplicate names.                                          |
| `removeInput({ metricId, name })`               | Drop the input *and* its current value entry.                                                 |
| `setInputValue({ metricId, name, value })`      | Type-checked write into `values`. When the input is flagged `nonNegative` and the value is a negative number, it's clamped to 0 at the slice boundary so a stray `-` keystroke doesn't poison downstream score calculations. |
| `setFormula({ metricId, formula })`             | Write the DSL source.                                                                         |
| `setVarWeight({ metricId, name, weight })`      | Per-component slider weight, integer-clamped. The UI bounds to `[0, MAX_WEIGHT]`; the slice clamps to `[0, 255]` defensively. |
| `setVarRange({ metricId, name, min, max })`     | Per-component judgement range. Both endpoints must be finite numbers. The slice does not enforce `min <= max` at the boundary; the UI's `normalizeToPercent` auto-swaps. |
| `resetMetric({ metricId })`                     | Re-seed the entire `MetricConfig` for that metric from the factory default.                   |
| `setMaterial({ metricId, isMaterial })`         | Toggle the metric's `isMaterial` flag. Flipping back to `true` clears any stale `notMaterialReason` so it doesn't resurface on a second toggle. |
| `setNotMaterialReason({ metricId, reason })`    | Free-form rationale shown in Reporting CSRD's "Topics not assessed" sub-section. No-op when the metric is currently material — the reason is tied to the not-material *decision*. |
| `setNarrative({ metricId, narrative })`         | Free-form PAT narrative shown under the metric in Reporting CSRD. Independent of the score — nothing here feeds the rating. |
| `addDocument({ metricId, document })`           | Append a `FileRef` to the metric's `documents` list — a supporting document at the metric level (one bilancio can back several inputs). Metadata only; the file *bytes* live in IndexedDB, not in Redux. Dispatched by `DocumentDropZone` after a successful `putAttachment`. |
| `removeDocument({ metricId, documentId })`      | Drop a `FileRef` by id. `DocumentDropZone` pairs this with `deleteAttachment(id)` so the bytes leave IndexedDB at the same time. |
| `addTableRow({ metricId, table, row })`         | Append a row to a structured table on the metric (B1's `sites` / `subsidiaries` / `certifications`). The caller builds the row via `defaultTableRow(schema)`; the slice stays schema-agnostic and persistence reconciles each row on load. |
| `removeTableRow({ metricId, table, index })`    | Drop the row at `index`. Out-of-range indices are no-ops, so a stale UI dispatching after a concurrent delete doesn't crash. |
| `setTableCell({ metricId, table, index, column, value })` | Update a single cell. Like `setInputValue`, type matching is the UI's responsibility (the column type is known there); a malformed value is rejected by the persist sanitizer on next load. |

## Strategy page

The Strategy window iterates the three scored areas (Environmental / Social / Governance), groups metrics by area into a `<fieldset>`, and renders one row per metric:

```
[ Metric name ]  [────●────slider────]  [ 5/10 ]  [ 10.0% ]
```

The share column is `weight / Σweights × 100`, recomputed on every render. As the user moves a slider, every other metric's share updates in real time — shares always sum to 100% regardless of where the raw weights sit. This is the **live-normalisation** model: the user sees the consequence of every adjustment without having to manually rebalance.

The footer pairs *Reset to defaults* (left) with the raw total `Σweights / (SCORED_METRICS.length × MAX_WEIGHT)` (right). The raw total is purely informational — score computation reads `weights` and normalises on demand, not the running total.

## Persistence

Weights and metric configs persist across reloads via the same `localStorage` layer that handles window state — see [`web/store/persist/persist.ts`](../../store/persist/persist.ts). The persisted blob is sanitised on load:

- **Materiality weights**: any metric id no longer in `SCORED_METRICS` is dropped, any newly-added metric gets the midpoint default, and every value is re-clamped to `[0, MAX_WEIGHT]`.
- **Metric configs**: each scored *or* disclosure id is seeded with either a valid persisted entry or the factory default. For valid entries, `reconcileValues` drops orphan keys, fills in missing values, and resets type-mismatched values; `reconcileWeights`, `reconcileRanges`, and `reconcileDocuments` do the same for the per-component slider state and the metric-level documents list — malformed entries drop silently rather than rejecting the whole metric.
- **Schema migration**: the version number is bumped when the shape changes incompatibly. The lenient `reconcile*` helpers let `MetricConfig` grow new optional fields (the `weights` and `ranges` maps, later `narrative` and per-metric `documents`) without rejecting older blobs — the user keeps their inputs, formula, and values across the upgrade and just gets empty defaults for the new fields.

### Schema versions

| v   | Change | Migration |
| --- | --- | --- |
| 1   | Original shape — `byId` keyed by registry id. | — |
| 2   | Added per-component `weights` and `ranges` maps. | Lenient: missing keys default to `{}`. |
| 3   | VSME coverage cleanup — retired 4 ESRS-only metrics (Value Chain Workers, Affected Communities, Consumers & End-Users, Supply Chain), added 9 VSME-aligned entries (B1/B2/C1 disclosures + B10/C3/C4/C6/C7/C8 scored). | Sanitizer drops unknown ids and seeds new ids from factory. |
| 4   | Company Profile inputs renamed to canonical fact names (`employees_headcount` → `total_employees`, `turnover_eur` → `revenue_eur`, `country_primary` → `country`). | `migrateCompanyProfileInputs` relabels the persisted inputs/values in place. |
| 5   | Introduced `MetricConfig.documents` — metric-level supporting documents for the GuidedDisclosure shell. | First pass of `migrateInputAttachments` lifted disclosure-only per-input attachments into `documents`. |
| 6   | Retired `InputDefinition.attachment` everywhere; the unified [`DocumentDropZone`](../../components/documentDropZone/DocumentDropZone.tsx) widget replaces the per-input paperclip in both editor shells. | `migrateInputAttachments` now runs on every metric (scored and disclosure), lifting any remaining legacy per-input attachment into `documents` so no file is lost. |
| 7   | Introduced `MetricConfig.tables` — list-shaped disclosure data (B1 sites with geolocation, subsidiaries when consolidated, certifications & labels). The B1 Company Profile inputs gained an explicit `reports_comprehensive` boolean (VSME §24(a) Option A vs B). Disclosure metrics (B1/B2/C1) no longer expose a materiality toggle and are force-normalized to `isMaterial: true`. `InputDefinition` gained optional `required` and `nonNegative` flags — additive, no migration needed. | `reconcileTables` walks each schema declared in [`lib/guided/tables.ts`](../../lib/guided/tables.ts), validates persisted rows against it (drops unknown columns, fills missing ones with type defaults, rejects type-mismatched values), and falls back to the seed when no rows are present so v6 blobs inherit the seeded registered-office row instead of an empty list. `isMaterial` is forced to `true` for every metric flagged `disclosure: true` regardless of the persisted value. |
| 8   | Energy Consumption reshaped from the single `kwh_total + kwh_renewable` pair to the four-cell VSME §29 grid (electricity × fuels × renewable × non-renewable). | `migrateEnergyConsumptionInputs` rewrites inputs and formula on older blobs, distributing the persisted total into the electricity row (fuels default to 0). |
| 9   | B1 Company Profile gained a `legal_name` input so the Reporting CSRD header names the undertaking instead of leaving the statement anonymous. | `migrateCompanyProfileLegalName` prepends the input with an empty value — the user fills in their own name; the factory seed's demo name is never injected into a real assessment. |

### Export / Import (JSON)

The full persisted state can be round-tripped to a JSON file via two buttons in the Reporting CSRD window's header (next to *Print / Save as PDF*). `serializeExportedState(state, attachments?)` in [`persist.ts`](../../store/persist/persist.ts) builds the same envelope shape that `localStorage` uses (`{ v: SCHEMA_VERSION, state, attachments? }`) and pretty-prints it (2-space indent) so a consultant can read the file in any text editor. `parseExportedState(text)` validates the envelope, checks the schema version against `KNOWN_SCHEMA_VERSIONS`, and pipes the payload through the same `sanitize()` used by `loadPersisted` — an export from a v6 machine imports cleanly into a v7 instance because the sanitizer runs the same forward migrations either way.

Attachment bytes ride along too. `serializeAttachments(refs)` in [`attachments.ts`](../../store/persist/attachments.ts) walks every `FileRef` listed in any metric's `documents[]`, reads each blob from IndexedDB, and base64-encodes it as a full data URL (`data:<mime>;base64,<payload>`). Those data URLs land in the envelope's optional `attachments?: Record<string, string>` field, keyed by `FileRef.id`. On import, `applyAttachments(map)` decodes each data URL with `fetch(dataUrl).then(r => r.blob())` and writes it back to IndexedDB *before* dispatching `hydrate()` — so the `documents[]` in the imported state already resolve to real bytes the first time the user clicks Open / Download. Size cost: roughly +33 % per file from the base64 encoding plus the pretty-print overhead, so an SME with 5 evidence PDFs of ~2 MB each lands at ~14 MB of JSON; acceptable for the school-project scale, would warrant a ZIP wrapper in a real deployment.

The import handler displays a `window.confirm()` before replacing data (the action is one-shot and overwrites in-memory state), then writes the attachments back to IndexedDB, dispatches `hydrate()`, and surfaces a Win2K-styled floating notification ([`Win2kNotification`](../../components/pages/objective/ReportingCsrd.tsx) — `position: fixed` bottom-right, doesn't reflow the report body, ✓ green icon for success or ⚠ red icon for parse errors, auto-dismisses after 4 s success / 8 s error) confirming the operation. The notification also fires on Export to confirm filename + attachment count.

### Document storage (IndexedDB)

Each metric can carry **N supporting documents** in its `MetricConfig.documents` list — bilancio, ISO certificates, policy PDFs, anything the user drops on the editor's `DocumentDropZone`. Only the lightweight metadata (`id`, `name`, `type`, `size`) lives in the `MetricConfig`, and so in the `localStorage` blob; the file **bytes** live in a separate **IndexedDB** store, [`web/store/persist/attachments.ts`](../../store/persist/attachments.ts). The split is deliberate: a couple of PDFs base64-encoded into `localStorage` would exhaust its shared ~5–10 MB quota and silently break all persistence, whereas IndexedDB's multi-hundred-MB quota holds documents comfortably. Everything there is best-effort — if IndexedDB is unavailable the app keeps working, a document just can't be stored or read.

Because the slice reducers are synchronous they can't touch IndexedDB, so a removed document / metric reset can leave the old blob behind. `gcAttachments`, run once after hydration in [`Providers.tsx`](../../store/Providers.tsx), sweeps every stored blob whose `id` is no longer referenced by any metric's `documents` list. The `DocumentDropZone` also calls `deleteAttachment(id)` immediately when the user removes a file, so gc is the safety net rather than the primary cleanup path.

## Per-metric editor

The editor lives in [`web/components/metricEditor/MetricEditor.tsx`](../../components/metricEditor/MetricEditor.tsx) — a single generic component parameterised on `metricId` (which `MetricConfig` to read from the slice) and `title` (header text). Each page under `web/components/pages/<area>/` is a thin wrapper that picks the registry id and the page title; no per-page editor logic. The B1/B2/C1 disclosures go through a parallel shell — [`GuidedDisclosure`](../../components/guidedDisclosure/GuidedDisclosure.tsx) — covered in its own section below.

All 17 scored metrics ship with domain-specific seeds today, calibrated for an Italian SME (~50 employees, ~1.5M€ revenue, light manufacturing). Each seed picks a representative real-world starting point with at least one obvious "improvement lever" — a missing certification, an unfilled boolean, a metric below sector benchmark — so the user lands on a usable score and immediately sees what to change. Most start `isMaterial: true`; Pollution and Biodiversity default to `isMaterial: false` with a profile-appropriate reason — they still carry a full editor body (inputs, formula, ranges, values), so flipping the materiality toggle on lands the user on a populated assessment, never on a blank form.

### Seed catalogue (material)

| Area | Metric | VSME / ESRS anchor | Headline lever |
| --- | --- | --- | --- |
| Environmental | Energy Consumption | B3 · ESRS E1 | ISO 50001 |
| Environmental | CO₂ Emissions | B3 · ESRS E1 / GHG Protocol | SBTi validation |
| Environmental | Water | B6 · ESRS E3 / GRI 303 | management plan |
| Environmental | Waste Management | B7 · ESRS E5 / GRI 306 | ISO 14001 |
| Environmental | GHG Targets | C3 · ESRS E1 | transition plan |
| Environmental | Climate Risks | C4 · ESRS E1 | adaptation actions |
| Social | Workforce | B8 · ESRS S1 / GRI 401, 404 | welfare programme |
| Social | Health and Safety | B9 · ESRS S1-14 / D.Lgs. 81/08 | ISO 45001 |
| Social | Pay and Training | B10 · ESRS S1 | bargaining + training mix |
| Social | Diversity and Inclusion | C5 · ESRS S1-9, S1-16 / Legge Golfo-Mosca | leadership representation |
| Social | Human Rights Policies | C6 · ESRS S1 | accident-prevention coverage |
| Social | Human Rights Incidents | C7 · ESRS S1/S2/S3/S4 | clean-record disclosure |
| Governance | Board Composition | C9 · ESRS G1 / Codice Autodisciplina | CEO/Chair split |
| Governance | Anti-corruption | B11 · ESRS G1 / D.Lgs. 231/2001, 24/2023 | Modello 231 |
| Governance | Controversial Sectors | C8 · ESRS G1 | clean exposure disclosure |

**Booleans are kept out of the score.** A yes/no flag (a certification held, a policy adopted) has no meaningful judgement range — it's either 0 or 100 normalized — so the seeds list booleans in `report = …`, not `score = …`: they are *disclosed* as figures, not blended into the rating. The "headline lever" for each seed is therefore typically a `report` disclosure (often a missing certification) plus, where relevant, an attached evidence document under the metric's `DocumentDropZone` — improving it changes what the company discloses, not its score.

## Guided disclosure shell

VSME §24 (B1 Company Profile), §26 (B2 Sustainability Policies), and §47 (C1 Business Strategy) ask for *identification data* and *narrative governance content*, not a 0..100 measurement. These three entries render through [`GuidedDisclosure`](../../components/guidedDisclosure/GuidedDisclosure.tsx) instead of the standard `MetricEditor`:

- Section-based form layout (Identification / Size & Operations / Reporting basis for B1; maturity flags for B2/C1) with per-section helper text citing the VSME paragraph.
- For B1, **structured tables** (declared in [`web/lib/guided/tables.ts`](../../lib/guided/tables.ts)) follow the input sections: a 6-column *Sites & geolocation* table (§24(e)(vi)(vii), §73–75), a *Subsidiaries covered* table visible only when `report_consolidated = true` (§24(d)), and a *Certifications & labels* table visible only when `has_certifications = true` (§25). Each schema declares fixed columns with name / type / label; data is the user's, schemas are code. Hidden tables still persist their data so a toggle off/on doesn't erase entries.
- A prominent narrative textarea where paragraph breaks survive — for B2 and C1 this carries the substance of the disclosure, alongside any structured fields above.
- The same `DocumentDropZone` widget as the scored editor — a user uploading the sustainability policy PDF on B2 sees it the same way as they'd upload the bilancio on Company Profile.
- **No** formula DSL, **no** score panel, **no** slider weights, **no** materiality toggle — these are general-information disclosures, not topical assessments. An undertaking can't sensibly declare itself "not material" on its own legal form, governance policies, or business model.

The section layout is declared once in [`web/lib/guided/sections.ts`](../../lib/guided/sections.ts) (keyed by metric id) rather than baked into the page components, so a future redesign re-uses the same `MetricConfig` data with a different grouping without touching the slice or the persisted blob. Inputs that aren't listed in any section fall back to a trailing "Other" block — a defensive net so a section-config typo can't make data disappear from the editor.

### Seed catalogue (default not-material — full editor body, opt-in)

| Area | Metric | Score components | Standards anchor | Default reason (SME profile) |
| --- | --- | --- | --- | --- |
| Environmental | Pollution | treated_share, voc_intensity, svhc_substances_count, pollution_violations | ESRS E2 / E-PRTR | Light manufacturing, no significant emissions to air/water/soil under E-PRTR thresholds |
| Environmental | Biodiversity | green_share, nearest_protected_km | ESRS E4 / Natura 2000 | Operations confined to existing industrial premises, no land use in/near protected areas |

These reasons (and the seeded values) are written from the Italian-SME perspective; a services company or a chemicals company would flip a different subset on/off and adjust the seed values accordingly. As with the material seeds, their boolean inputs (biodiversity plan, …) are disclosed via `report = …`, not scored. The earlier ESRS-only metrics — Value Chain Workers, Affected Communities, Consumers & End-Users, Supply Chain — were retired in the v3 schema migration and folded into VSME B1/B2/C6/C7/C8; see the schema versions table above.

### What the editor exposes

- **Inputs table** — one row per `InputDefinition`. The `Name` cell is azure (matches the formula's input identifiers); the `Type` cell is coloured per type (number → green, boolean → teal, string → orange — same as the literal of that type would be inside the formula); a red asterisk after the human label flags inputs flagged `required` (B1 identification fields, principally). The `Value` cell renders type-specific controls (number / checkbox / text); numeric fields flagged `nonNegative` carry a `min={0}` hint and the slice clamps any negative value to 0 at dispatch time. A `×` button removes the input. Supporting documents are no longer attached per-input — the metric-level [`DocumentDropZone`](../../components/documentDropZone/DocumentDropZone.tsx) below the formula owns all evidence (one bilancio backs many inputs); the per-input *Attach…* cell that earlier versions carried was retired in the v6 schema migration.
- **Add-input row** — same 5-column grid as the table above. The `Value` cell is empty (the value is set after the input is added); when validation fails (empty name, reserved keyword, duplicate, invalid identifier), the error message renders *in that same Value cell*, in red.
- **Formula textarea** — a syntax-highlighted overlay sits behind a transparent textarea. The wrapper paints the white sunken-bevel surface; the overlay paints coloured spans on top of it; the textarea (transparent text, transparent background) provides the caret and selection. While the user is typing an identifier, a **Copilot-style inline ghost completion** appears in muted grey directly after the caret, suggesting the top matching input / computed / keyword / built-in (case-insensitive prefix, names ranked above language keywords, exact matches filtered out). `Tab` accepts the suggestion; `Esc` dismisses it for the current prefix. The ghost is rendered by a second overlay whose prefix portion is `color: transparent` — same font and padding as the textarea, so the layout takes the same horizontal space and the ghost lands at the caret without any DOM measurement. See [`formula-dsl.md`](../architecture/formula-dsl.md#autocomplete-helper-suggestts) for the activation rules.
- **Live scope chips** — under the formula, every variable in scope at the end of evaluation (inputs *and* computed, except `score`) renders as a small chip "name = value", coloured by kind (azure for inputs, violet for computed). Lets the user verify each step of the computation without re-doing the math in their head.
- **Component weights & ranges section** — appears under the formula whenever `score = …` references one or more variables. A single header row above the data labels the four numeric columns (Range / Share / Contribution / Headroom) — the variable, slider, and raw-weight columns are intentionally unlabelled because their content already carries its own meaning. The Range header is left-aligned to match the inline `[min] – [max]` editor below it (a flex block that takes its natural width from the left of its cell); the other three are right-aligned to match their numeric data. Then one row per component: name (with `−` prefix for negative-direction), weight slider, raw weight (`n/MAX`), inline `[min] – [max]` range editor, share %, **contribution** (`share × normalized / 100` — rating points the row currently delivers to the metric's score), and **headroom** (`share × (100 − normalized) / 100` — rating points still on the table at 100% normalized). Contribution and headroom mirror the columns in the report's per-metric Components table, so the same weighted-impact picture is visible while editing — drag a slider and the impact-in-points readouts update with the share %, instead of forcing the user to convert from share to delivered points in their head. Both impact cells fall back to a dash when the formula doesn't evaluate (the share % stays live because it's purely user-controlled). Reuses the `win2k-slider` class from Strategy; the range fields are uncontrolled inputs that commit on blur or Enter so partial typing (`1.`, `-`) doesn't get rejected mid-keystroke.
- **Help panel** — a `?` button in the section legend toggles an inline reference card with operators, keywords, built-ins, the calculator-style `%` rule, and **the components-and-sliders convention specific to this editor** (the `score = …` declaration semantics, the role of `+`/`−` for direction, the fallback for complex expressions). Local to this editor, not a system-wide doc.
- **Score footer** — single row: `Score`, the rating value `n / 100`, and the `Reset to defaults` button. The rating is `Math.round(...)`; it's `—` while the formula has an error and `waiting for data` if `score` was never assigned.

### Live evaluation

The component compiles the formula via `compile(src)` once per source change, then `evaluate(ast, values)` runs on every input-value change without re-parsing. The slider section reads its components from `extractScoreVarsFromText(src)` — *not* from the compiled AST — so the rows stay visible (and adjustable) even when the wider formula has a parse error somewhere else. The text extractor tries the full compile first, then a line-isolated parse of the last `score = …` line, then a regex tier as last resort; see [`formula-dsl.md`](formula-dsl.md#score-vars-extractor-scorevarsts) for the three-tier rationale. Errors from compile or evaluate surface as a red inline message directly under the textarea (line/col + message); the rating value reads `—` while the formula has an error, but the slider rows themselves stay populated.

### Why the textarea is a custom overlay, not a code editor

Monaco / CodeMirror would handle the syntax highlighting better, but they bring 100kB+ of bundle weight and don't visually fit the Win2K shell. For a DSL with ~10 variables and ~5 operators per formula, a textarea + transparent overlay + the formula library's `highlight()` segment list is enough. The bottleneck for users isn't the editor — it's understanding the language and the metric's domain.

## Rating ESG aggregation

The Rating ESG window walks every entry in `SCORED_METRICS`, calls `computeMetricRating(config)` to get its 0..100 rating, and reads its materiality weight from the `esg` slice. It then computes:

```
overall   = Σ(rating_i × materiality_i) / Σ(materiality_i)
area(A)   = Σ(rating_i × materiality_i for i in A) / Σ(materiality_i for i in A)
share(i)  = materiality_i / Σ(materiality_j) × 100
```

A metric whose rating is `null` (formula doesn't compile, evaluation throws, no usable score variables) is silently dropped from both the numerator and the denominator. The alternative — propagating `null` upward — would make the overall ESG score vanish whenever the user is mid-edit on any single metric, which feels punitive for a panel that should always show the best-effort number.

The page is **read-only**: it links back to the Strategy window for materiality changes (via `dispatch(openWindow("objective/strategy"))`) and to each metric's own editor for formula / range / slider changes. No controls of its own.

The per-metric rating bar is colour-banded — red below 40, orange 40–70, green above 70 — which lines up with how field ESG ratings are described qualitatively (CCC/B/BB → A/AA → AAA-ish). It's visual shorthand, not a methodological claim.

## Reporting CSRD

The Reporting CSRD window consumes everything (`metricsById`, `materiality`, the rating runner, the registry) and lays it out as a CSRD-flavoured **sustainability statement**: a read-only document view with executive summary, materiality matrix, per-metric sections, and a disclaimer. No state of its own — every change made elsewhere reflects here on the next render.

### Structure

1. **Document header** — title, FY tag (read live from B1's `reporting_year` input), generated date, and a flex-row action cluster on the right with three no-print buttons: *Print / Save as PDF*, *Export JSON*, *Import JSON…*. The actions sit on the same horizontal strip as the title so they're reachable without scrolling through the whole statement. The previous-year fields (`kwh_previous`, `tco2_previous`, …) used by the `reduction` components are manually entered per metric — there is no automated year-end rollover button; that lever lived briefly but added more UI than value.
2. **Executive summary** — overall ESG score (large) plus the three area sub-scores. Same data as Rating ESG, restated in document register.
3. **General information** — one `DisclosureSection` per VSME B1/B2/C1 entry, ahead of the materiality-weighted sections so the statement reads in VSME order. Each block shows the VSME tag (e.g. *VSME B1 (Basic)*), the user's narrative, a flat key=value list of the inputs (boolean toggles, NACE code, headcount, …) and — for B1 — the three structured tables: *Sites & geolocation*, *Subsidiaries covered* (only when the report is consolidated), and *Certifications & labels* (only when the company holds any). Empty tables degrade to a *None reported* row so the topic is visible to the reader even when the company has nothing to declare. Block carries `break-inside: avoid` so the print engine keeps it on one page when there's room. Materiality assessment is the next section because these disclosures are always material by definition — they don't take part in the topical materiality matrix.
4. **Materiality assessment** — table of every metric flagged material with its Strategy weight and ESRS code (`E1`, `S1`, `G1`, …), followed by an explicit "Topics not assessed" sub-table sourced from the metrics flagged `isMaterial: false`. The user's free-form rationale (`notMaterialReason`, edited in the metric editor) appears as the right-hand cell. Disclosing what is *not* covered is part of the CSRD self-discipline; silence would be worse than honesty. The two tables are derived dynamically from the slice — there is no separate hardcoded "not covered" list to keep in sync.
5. **Per-area sections** — one per E/S/G area, with a metric block per scored window. Each metric block shows:
   - Title + ESRS code subtitle (e.g. "Energy Consumption · ESRS E1");
   - Materiality share + raw weight;
   - Rating bar + numeric value;
   - One-sentence factual narrative (auto-generated). Picks components by **weighted impact on the metric's score**, not by raw normalized %. Since `rating = Σ (share_i / 100) × normalized_i`, each component contributes `share × normalized / 100` rating points and could add `share × (100 − normalized) / 100` more if it reached 100%. "Highest contribution" = max of the former (currently delivering the most points), "Greatest improvement opportunity" = max of the latter (biggest lever to move the score). Ranking on raw normalized would mislabel a low-weight 90% component as the biggest contributor and a low-weight 10% one as the biggest opportunity — neither moves the score much. Numbers in parentheses are reported in **rating points**, the same 0-100 scale as the metric;
   - **VSME §29 table** (Energy Consumption only) — the 2×2 *Electricity × Fuels by Renewable × Non-renewable* breakdown the standard mandates, rendered in MWh (÷1000 from the kWh inputs). Sits between Narrative and Inputs because it *is* the canonical disclosure presentation for B3, and a reader of the printed report sees the §29 table before the raw cell values that produced it. Driven directly off `MetricConfig.values` — totals are computed at render time so a half-filled metric still renders cleanly;
   - **Inputs** — definition list (label + identifier + value). Supporting documents live at the metric level (see *Supporting documents* appendix in item 6 below), not per-input;
   - **Methodology — formula** — code block(s) of the user's DSL source. ESRS 1 §53-54 requires methodology disclosure; for our app the formula *is* the methodology, so showing it is more compliant than hiding it. When the metric declares a `report = …` line, the source is shown as **two backward slices** computed by [`sliceFormula`](formula-dsl.md): the "score formula" (statements feeding `score`) and the "disclosure formula" (statements feeding the `report = …` figures). The slices are independent and a statement feeding both is repeated in both; with no `report = …` line a single un-split "formula" block is shown;
   - **Components** — table with column per dimension (Component, Direction, Range, Raw, Normalized, Share, Contribution, Headroom). The two trailing columns expose the same per-component arithmetic the narrative uses for its picks: **Contribution** = `share × normalized / 100` rating points (what this dimension is currently giving the metric's score) and **Headroom** = `share × (100 − normalized) / 100` rating points (what it could still add at 100% normalized). Showing them per-row makes the weighted picks in the narrative line verifiable at a glance instead of asking the reader to multiply Share by Normalized themselves;
   - **Disclosure figures** — definition list of the variables named in the formula's `report = …` line, with their evaluated values. Quantitative figures the metric discloses for the reader (absolute kWh, tCO₂e, headcount), carried independently of the score — no weight, no range. Rendered only when the formula declares a `report = …` line. See [`formula-dsl.md`](formula-dsl.md) for the `report` statement;
   - **Narrative** — the user's free-form `MetricConfig.narrative`, a PAT-style explanation, rendered under its own heading only when non-empty so it reads as deliberate commentary distinct from the auto-generated factual sentence above.
6. **Supporting documents** — an appendix listing every file attached to a metric (topic · filename · size), rendered only when at least one attachment exists. The on-screen table puts a download icon at the left of each row + the filename as a click-to-open link (the icon force-saves via `a.download = name`; clicking the filename opens the blob in a new tab so PDFs / images preview inline). The whole section carries `breakInside: avoid` so the print engine keeps it on one page when there's room. **Image attachments** (PNG / JPG / SVG / WebP) are additionally embedded inline below the table as `<img>` previews via the `AttachmentImagePreviews` component — `<img>` survives Chromium's print color-adjust opt-out (unlike `background-image`), so the printed PDF carries the actual image bytes. Non-image formats (PDF / DOCX / ZIP) **can't** be inlined: `window.print()` doesn't merge external files. Those are listed by name + size in the table; the JSON export embeds the bytes for full round-trip.
7. **Footer** — disclaimer ("self-assessment, not audited, not a substitute for the official CSRD statement under Directive (EU) 2022/2464"). The Print / Export / Import buttons live in the document header (see item 1) so a user doesn't have to scroll to the end to act.

### ESRS mapping

Each scored metric carries an `esrs: { code, topic }` block on its `WindowDefinition` entry in [`web/lib/windows/registry.ts`](../../lib/windows/registry.ts). The report reads it directly off the registry — single source of truth, no parallel mapping table. A future sector-template preset could override the codes via a registry decorator without touching the report component.

### Print support

The user prints the report by hitting the "Print / Save as PDF" button, which calls `window.print()`. The `@media print` block in [`globals.css`](../../app/globals.css) is engineered around three concrete print bugs that the Win2K shell + colour-aware report would otherwise cause:

1. **Printing only the visible viewport instead of the full report.** The window root is `position: absolute; inset: 10%` (an 80 % bounding box) and the bodyContent inside it has `overflow: auto` (a scrollable inner viewport). Without intervention, the print engine sees the report constrained to that visible-window rectangle and prints exactly what fits — a "simplified" first-page snippet rather than the multi-page document. Fix: hide every element via `visibility: hidden`, re-show the `.printable-report` subtree, and use `*:has(.printable-report)` to strip `position`, `overflow`, `height`, `inset`, `padding`, `margin`, and `box-shadow` from every ancestor. The report flips to `position: static; width: 100 %` and flows freely from the top of the page; the print engine paginates across as many pages as it needs.
2. **Section headings orphaned at the bottom of a page.** The h2 area headings ("Environmental", "Social", "Governance") would land at the bottom of one page while the first metric block jumped to the next. Fix: `breakAfter: avoid` on `h2`/`h3`/`h4` and on `metricHeader`. The print engine now pushes any heading that can't be followed by content on the same page down to the next page. `metricBlock` retains its `breakInside: avoid` so each per-metric section stays whole; `breakInside: avoid` is also added to `metricHeader` for the rare case where a metric is too tall to fit and the engine has to split it anyway (the title and rating row stay together).
3. **Coloured fills printing as white.** Chromium-family browsers strip background colours during print to save ink, which gutted the rating bars (red/orange/green fills became invisible) and flattened the metric block / panel surfaces to all-white. Two-layer fix:
   - `print-color-adjust: exact` (and `-webkit-print-color-adjust: exact` for Chromium/Safari) on `.printable-report` and every descendant. The browser is told to opt out of ink-saving for the report. Text colours print fine without this — only background-paint surfaces (panel backgrounds, code-block surfaces) needed the explicit opt-in.
   - `RatingBar` renders the coloured fill as an SVG `<rect>` rather than a div with a CSS background. The CSS hint above is honoured by most browsers, *but the user's manual "Background graphics" toggle in the print dialog still wins* — when it's off, divs with backgrounds print white regardless of the page's CSS. SVG fills are treated as content (like text), bypassing that machinery entirely. The bar is the metric's primary visual signal; making it survive any combination of browser and user settings is worth the few extra lines of SVG. The wrapper div still carries the sunken bevel via box-shadow — that's purely decorative, so losing it in ink-saving mode is acceptable.

Other print details: the Print button itself carries the `.no-print` class so it never appears in the printed output. `@page { margin: 1.5cm }` leaves room for browser-added headers/footers.

## What's not built yet

- **No historical inputs.** Values are current-year only — `MetricConfig.values` is a flat `Record<name, Value>`. The `_previous` fields used by `reduction` components are manually entered: at year-end the user copies the current total into the previous-year slot and updates the current values for the new year. A future iteration could widen `values` to `Record<year, Record<name, Value>>` and add a `prev(x)` DSL built-in, but the present trade-off is "one less button, one more input cell to copy by hand".
- **No sector-aware materiality presets.** A real ESG tool would offer industry templates ("Banking", "Oil & Gas", "Manufacturing") that pre-fill both Strategy's materiality sliders *and* per-metric ranges (energy intensity expectations differ wildly by sector). Easy to add later as a `Record<string, …>` per industry; out of scope for now.
- **No report-level narrative.** Per-metric narrative is editable (`MetricConfig.narrative`, shown under each metric in Reporting CSRD) and the `report = …` statement lets the user choose per-metric disclosure figures — but the report's *cross-cutting* text (executive-summary commentary, transition plans, sector-specific framing) is still auto-generated only. A future iteration could add an `esgReport` slice with per-section text overrides at the document level.
- **No CSRD targets / transition plans.** ESRS E1-4 (climate transition plan), S1-5 (workforce targets), etc. require forward-looking targets per metric. The data model could grow a `targets: Record<name, { value: number; year: number }>` per metric and the report would show progress vs target — out of scope for now.
