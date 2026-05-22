import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import { INFORMATION_METRICS } from "@/lib/scoring/config";
import type { Value } from "@/lib/formula";

// User-programmable per-metric config: a list of named/typed inputs, a
// formula script (DSL — see web/lib/formula), and the user's current
// values for those inputs. Title and area still come from the registry,
// which stays the source of truth for window identity; this slice owns
// only the editable side.

export type InputType = "number" | "boolean" | "string";

// Metadata for a file attached to an input as supporting evidence.
// The bytes live in IndexedDB (see store/persist/attachments.ts) keyed
// by `id`; only this lightweight record is held in Redux / localStorage.
export interface FileRef {
  // Random key into the IndexedDB attachment store.
  id: string;
  // Original filename, shown in the editor and the report.
  name: string;
  // MIME type as reported by the browser ("" when it gave none).
  type: string;
  // Size in bytes — shown so the user can sanity-check the upload.
  size: number;
}

export interface InputDefinition {
  // Identifier the formula references. Must be a valid identifier
  // ([a-zA-Z_][a-zA-Z0-9_]*) and not collide with a DSL keyword/builtin —
  // the input editor enforces both before dispatching addInput.
  name: string;
  type: InputType;
  // Optional human-facing label shown next to the input row in the editor.
  // Falls back to `name` when absent.
  label?: string;
  // VSME Basic Module disclosure that must be provided. The editor
  // surfaces this with an asterisk next to the label so the user
  // can tell core identification / compliance fields apart from
  // optional ones at a glance. Not enforced at dispatch time (a
  // partial entry should not block editing), only visual. Default
  // is `false` (optional).
  required?: boolean;
  // Reject negative numbers for inputs that have no physical
  // negative meaning (energy in kWh, water in m³, headcount,
  // hours worked, incidents). The slice clamps negative values to
  // 0 at the dispatch boundary so a typo like `-5` doesn't poison
  // downstream score calculations (a negative consumption would
  // produce nonsensical intensities). Some numeric fields *can*
  // legitimately go negative (gender pay gap can be negative when
  // women earn more than men), so this is opt-in per input rather
  // than blanket on every `type === "number"`. Default is `false`
  // (any finite number accepted).
  nonNegative?: boolean;
}

export interface VarRange {
  min: number;
  max: number;
}

export interface MetricConfig {
  // Materiality assessment — whether the user has decided this ESRS
  // topic applies to their organisation. When `false`, the metric is
  // shown only as a "Topics not assessed" entry in Reporting CSRD,
  // is skipped from RatingEsg's aggregate, and the editor hides
  // inputs/formula/sliders behind the not-material panel. The CSRD
  // framework treats every ESRS topic as "must be addressed" — the
  // user either does the assessment or explicitly declares it not
  // material; silence is not an option in a real statement, and we
  // mirror that discipline here.
  isMaterial: boolean;
  // Free-form rationale shown in the report when `isMaterial: false`
  // (e.g. "Not material: small office, no industrial process pollution").
  // Optional; rendered only when present.
  notMaterialReason?: string;
  inputs: InputDefinition[];
  formula: string;
  // Current-year values keyed by input name. Always has the same keys as
  // `inputs` — the addInput / removeInput reducers keep this
  // invariant. A future migration to per-year history would wrap this in
  // `Record<year, Record<name, Value>>` (see persist.ts for the upgrade
  // path).
  values: Record<string, Value>;
  // Per-variable raw weights for the slider section under the formula.
  // Keys are the identifiers referenced in the RHS of `score = …`
  // (extracted at render time via `extractScoreVars`). Values are
  // 0..MAX_WEIGHT — normalized to percentage shares at display time, the
  // same shape Strategy uses for materiality weights. Variables not
  // present in this map default to MAX_WEIGHT in the UI, matching
  // Strategy's "everything matters equally" reset.
  //
  // Stale keys (variables removed from the formula) are kept in the map
  // so a temporary edit to `score = …` doesn't wipe out a user's chosen
  // weight; only the variables currently extracted from the formula
  // surface as sliders.
  weights: Record<string, number>;
  // Per-variable judgement range for the slider section. Each component
  // referenced in `score = …` carries a [min, max] interval the user
  // declares as "what counts as bad / good for this variable on its
  // native scale" — the system normalizes the variable's evaluated
  // value to 0..100 within that range before mixing components into the
  // rating. Variables without an entry here default to [0, 100], the
  // identity for already-normalized components.
  ranges: Record<string, VarRange>;
  // Free-form narrative shown under the metric in the Reporting CSRD
  // window — the PAT-style explanation (data provenance, actions taken,
  // context) that numbers alone can't carry. Deliberately separate from
  // the score: nothing here feeds the rating. Optional; the report
  // renders the narrative block only when the text is non-empty.
  narrative?: string;
  // Structured tables — list-shaped disclosure data that doesn't fit
  // the single-row inputs model. Keyed by `TableSchema.name`; each
  // entry is the user's rows for that table in display order. The
  // schemas themselves live in `lib/guided/tables.ts` (code, not
  // persisted) — only the data crosses the localStorage boundary.
  // Today B1 (sites, subsidiaries, certifications) is the only
  // consumer; future metrics opt in by declaring a schema in the
  // tables module. Optional; metrics with no schema persist nothing.
  tables?: Record<string, Record<string, Value>[]>;
  // Disclosure-level supporting documents — a flat list of file
  // attachments that belong to the metric as a whole rather than to
  // any single input. Used by the GuidedDisclosure UI (VSME B1/B2/C1)
  // where one bilancio backs every size number at once and pinning
  // it to a single `revenue_eur` would mis-frame the evidence. The
  // scored MetricEditor continues to use `inputs[].attachment` for
  // its per-input evidence; both fields coexist and both feed the
  // Reporting CSRD "Supporting documents" appendix. The bytes live
  // in IndexedDB keyed by `id`, exactly like `InputDefinition.attachment`.
  documents?: FileRef[];
}

// Per-type "blank" used when adding a new input or repairing a missing
// value at sanitize time. Numeric default of 0 means a freshly-added
// numeric input shows an empty-looking field that doesn't crash arithmetic
// against existing inputs (the formula may still divide-by-zero, which
// produces an honest evaluation error rather than a silent bad number).
export function defaultValueFor(type: InputType): Value {
  if (type === "number") return 0;
  if (type === "boolean") return false;
  return "";
}

function valueMatchesType(v: unknown, type: InputType): v is Value {
  if (type === "number") return typeof v === "number" && Number.isFinite(v);
  if (type === "boolean") return typeof v === "boolean";
  return typeof v === "string";
}

interface MetricsState {
  byId: Record<string, MetricConfig>;
}

// Seed for Energy Consumption — calibrated for an Italian SME doing
// light manufacturing (~200 MWh/year, ~1.5M€ revenue), the kind of
// company GRI 302 / ESRS E1 reporting tooling actually targets. The
// formula computes its score components on their *natural scale*
// (fractions, kWh/€); the judgement of "what counts as good" lives in
// the per-component ranges below — no `* 100` rescaling in the
// formula because the range does that work.
//
// Variables — every entry contributes to the score with equal slider
// weight by default. Numeric ones land on their calibrated 0..100
// judgement range; booleans collapse the 0..1 endpoint pair, so `true`
// maps to 100% and `false` to 0% — that's the binary "have the lever /
// not" signal the narrative refers to.
// - `renewable_share`  — fraction of consumed energy from renewable
//                        sources. Higher is better.
// - `reduction`        — year-over-year reduction in absolute kWh.
//                        Higher is better; an increase clamps to 0
//                        (saturated at the bad end of the rating).
// - `iso_50001`        — boolean: presence of ISO 50001 energy
//                        management certification. SMEs rarely have
//                        it (it's expensive to maintain) — a clear
//                        improvement lever rather than a baseline.
// - `energy_intensity` — kWh per € of revenue. *Lower* is better,
//                        encoded with `−` in the score expression so
//                        the slider engine inverts the normalized
//                        contribution.
//
// Seed values represent an SME that's started its energy transition
// (30% renewables, 7% YoY reduction, decent intensity) but hasn't
// gone for the ISO 50001 cert — the missing certification is the
// single biggest score drag and the narrative's "main improvement
// lever". With midpoint weights the rating works out to roughly
// 42 / 100.
// Seed for CO₂ Emissions — calibrated for the same Italian SME profile
// as the energy seed (~200 MWh/year, ~1.5M€ revenue, light
// manufacturing). The formula again computes components on their
// natural scale and lets the per-component ranges do the "what's good"
// judgement work.
//
// Variables — every entry contributes to the score with equal slider
// weight by default. Numeric ones land on their calibrated 0..100
// judgement range; booleans collapse the 0..1 endpoint pair, so `true`
// maps to 100% and `false` to 0% — that's the binary "have the lever /
// not" signal the narrative refers to.
// - `reduction`         — year-over-year reduction in absolute tCO₂
//                          (Scope 1 + 2). Higher is better; an
//                          increase clamps to 0.
// - `sbti_validated`    — boolean: presence of SBTi (Science Based
//                          Targets) validation. SMEs rarely have it;
//                          a clear improvement lever.
// - `carbon_intensity`  — kgCO₂ per € of revenue (computed in the
//                          formula as `total * 1000 / revenue` so
//                          the value sits in a range humans can read,
//                          ~0.02–0.2 instead of 2e-5–2e-4 tCO₂/€).
//                          *Lower* is better, encoded with `−` in the
//                          score expression.
//
// Seed values: an SME with Scope 1 ≈ 50 tCO₂ (gas heating, small
// fleet) and Scope 2 ≈ 40 tCO₂ (location-based, ~200 MWh × 0.2
// kgCO₂/kWh after the energy seed's renewable share), down 14% from
// last year, no SBTi commitment yet. With midpoint weights this lands
// around 59/100 — the strong YoY reduction and decent intensity hold
// up the score; the unmet SBTi flag contributes a 0-pt component
// that pulls the average down.
const CO2_EMISSIONS_SEED: MetricConfig = {
  isMaterial: true,
  inputs: [
    {
      name: "scope1_tco2",
      type: "number",
      label: "Scope 1 emissions (tCO₂eq/year)",
      nonNegative: true,
    },
    {
      name: "scope2_tco2",
      type: "number",
      label: "Scope 2 emissions (tCO₂eq/year, location-based)",
      nonNegative: true,
    },
    {
      name: "tco2_previous",
      type: "number",
      label: "Previous year total (tCO₂eq/year)",
      nonNegative: true,
    },
    // `revenue_eur` resolved as a fact from Company Profile.
    {
      name: "sbti_validated",
      type: "boolean",
      label: "SBTi-validated reduction targets",
    },
  ],
  formula: `total_emissions = scope1_tco2 + scope2_tco2
reduction = (tco2_previous - total_emissions) / tco2_previous
carbon_intensity = total_emissions * 1000 / revenue_eur

score = reduction + sbti_validated - carbon_intensity
report = total_emissions, scope1_tco2, scope2_tco2, carbon_intensity, sbti_validated`,
  narrative:
    "Scope 1 covers natural-gas heating and the company fleet; Scope 2 is location-based, derived from metered electricity. Total emissions fell ~14% year-on-year, mainly through the higher renewable electricity share. No SBTi-validated reduction target has been set yet — formalising one is the next planned step.",
  values: {
    scope1_tco2: 50,
    scope2_tco2: 40,
    tco2_previous: 105,
    sbti_validated: false,
  },
  weights: {},
  // - reduction [0, 0.1]: same scale as the energy seed — 10% YoY is
  //   "excellent" for an SME without a major retrofit; values above
  //   that saturate, increases clamp to 0.
  // - sbti_validated [0, 1]: identity for the boolean.
  // - carbon_intensity [0.02, 0.2] kgCO₂/€: 0.02 is "world-class
  //   efficient" for light manufacturing/services, 0.2 is "definitely
  //   too emission-heavy" (above the typical Italian SME-industry
  //   median around 0.15). The `−` sign in the score expression
  //   inverts the contribution.
  ranges: {
    reduction: { min: 0, max: 0.1 },
    sbti_validated: { min: 0, max: 1 },
    carbon_intensity: { min: 0.02, max: 0.2 },
  },
};

// Seed for Water Usage — same Italian SME profile (~1.5M€ revenue,
// light manufacturing). GRI 303 / ESRS E3 indicators expressed on
// their natural scale; the per-component ranges encode the "what
// counts as good" judgement.
//
// Variables — every entry contributes to the score with equal slider
// weight by default. Numeric ones land on their calibrated 0..100
// judgement range; booleans collapse the 0..1 endpoint pair, so `true`
// maps to 100% and `false` to 0% — that's the binary "have the lever /
// not" signal the narrative refers to.
// - `recycle_share`           — fraction of water demand met by
//                                recycled / reused water. Higher is
//                                better.
// - `reduction`               — year-over-year reduction in absolute
//                                m³. Higher is better; an increase
//                                clamps to 0.
// - `water_management_plan`   — boolean: formal water management
//                                plan in place (a leading indicator —
//                                companies with a plan tend to
//                                improve year-on-year, those without
//                                rarely do).
// - `water_intensity`         — litres per € of revenue (formula
//                                multiplies m³ × 1000 so the value
//                                sits in a readable range, ~0.5–3
//                                instead of 5e-4–3e-3 m³/€). *Lower*
//                                is better, encoded with `−` in the
//                                score expression.
//
// Seed values: 2000 m³/year (a typical light-manufacturing SME — ~5
// m³/day for cleaning, sanitary, light process water), 10% recycled
// (the floor most SMEs achieve without a dedicated water system),
// 9% YoY reduction, no formal water management plan. With midpoint
// weights this lands around 44/100 — the missing plan contributes a
// 0-pt component, as the narrative anticipates.
const WATER_USAGE_SEED: MetricConfig = {
  isMaterial: true,
  inputs: [
    {
      name: "m3_total",
      type: "number",
      label: "Total water withdrawal (m³/year)",
      nonNegative: true,
    },
    {
      name: "m3_recycled",
      type: "number",
      label: "Recycled / reused water (m³/year)",
      nonNegative: true,
    },
    // VSME §35 second sentence — "the undertaking shall separately
    // present the amount of water withdrawn at sites located in
    // areas of high water-stress". A pure disclosure (not scored):
    // a company in a water-stress area cannot help its location,
    // and downstream readers (banks, large customers) want the
    // raw figure to do their own water-risk assessment. The
    // Aqueduct Water Risk Atlas is the canonical reference for
    // classifying sites; the user enters the total volume across
    // any such sites.
    {
      name: "m3_high_water_stress",
      type: "number",
      label: "Withdrawal at sites in high water-stress areas (m³/year)",
      nonNegative: true,
    },
    // VSME §36 — "If the undertaking has production processes in
    // place which significantly consume water, it shall disclose
    // its water consumption calculated as the difference between
    // its water withdrawal and water discharge from its production
    // processes." Captured as a single discharge volume; the
    // formula derives consumption = withdrawal − discharge. For an
    // SME whose process water just flows back to the municipal
    // network (sanitary, cleaning), discharge ≈ withdrawal and the
    // computed consumption sits close to zero.
    {
      name: "m3_discharge",
      type: "number",
      label: "Water discharged from production processes (m³/year)",
      nonNegative: true,
    },
    {
      name: "m3_previous",
      type: "number",
      label: "Previous year withdrawal (m³/year)",
      nonNegative: true,
    },
    // `revenue_eur` resolved as a fact from Company Profile.
    {
      name: "water_management_plan",
      type: "boolean",
      label: "Formal water management plan",
    },
  ],
  formula: `recycle_share = m3_recycled / m3_total
reduction = (m3_previous - m3_total) / m3_previous
water_intensity = m3_total * 1000 / revenue_eur
water_consumption = m3_total - m3_discharge

score = recycle_share + reduction + water_management_plan - water_intensity
report = m3_total, m3_recycled, m3_high_water_stress, m3_discharge, water_consumption, recycle_share, water_intensity, water_management_plan`,
  narrative:
    "Water is withdrawn from the municipal network for sanitary use, cleaning, and light process needs. Around 10% is reused after basic treatment; withdrawal fell ~9% year-on-year following leak repairs. The Milan production site is not classified as a high water-stress area by the Aqueduct Water Risk Atlas, so the §35 high-stress withdrawal is zero. About 90% of withdrawn water is discharged back to the municipal network after use; the residual ~10% is the share retained or evaporated in cleaning operations (the §36 water-consumption figure). A formal water management plan has not yet been adopted.",
  values: {
    m3_total: 2000,
    m3_recycled: 200,
    m3_high_water_stress: 0,
    m3_discharge: 1800,
    m3_previous: 2200,
    water_management_plan: false,
  },
  weights: {},
  // - recycle_share [0, 0.5]: 50% recycling is "excellent" for an SME
  //   (above ~30% requires real reuse infrastructure — closed loops,
  //   greywater, treated process water).
  // - reduction [0, 0.1]: same scale as energy/CO₂ seeds — 10% YoY
  //   is "excellent" without a major retrofit; increases clamp to 0.
  // - water_management_plan [0, 1]: identity for the boolean.
  // - water_intensity [0.5, 3] L/€: 0.5 is "world-class water-thrifty"
  //   (services, dry assembly), 3 is "definitely too water-heavy" for
  //   light manufacturing (real water-intensive sectors — beverage,
  //   textile, paper — sit above this and would warrant their own
  //   sector range). The `−` sign in the score expression inverts
  //   the contribution.
  ranges: {
    recycle_share: { min: 0, max: 0.5 },
    reduction: { min: 0, max: 0.1 },
    water_management_plan: { min: 0, max: 1 },
    water_intensity: { min: 0.5, max: 3 },
  },
};

// Seed for Waste Management — same Italian SME profile (~1.5M€
// revenue, light manufacturing). GRI 306 / ESRS E5 (resource use and
// circular economy) indicators expressed on their natural scale; the
// per-component ranges encode the "what counts as good" judgement.
//
// Variables — every entry contributes to the score with equal slider
// weight by default. Numeric ones land on their calibrated 0..100
// judgement range; booleans collapse the 0..1 endpoint pair, so `true`
// maps to 100% and `false` to 0% — that's the binary "have the lever /
// not" signal the narrative refers to.
// - `recycle_share`     — fraction of waste diverted from disposal
//                          (recycled, reused, recovered). Higher is
//                          better. The headline circular-economy metric.
// - `reduction`         — year-over-year reduction in absolute tonnes.
//                          Higher is better; an increase clamps to 0.
// - `iso_14001`         — boolean: ISO 14001 environmental management
//                          certification. The umbrella standard most
//                          relevant to waste/disposal practices for an
//                          SME without a sector-specific cert.
// - `hazardous_share`   — fraction of total waste classified as
//                          hazardous (oils, solvents, batteries, …).
//                          *Lower* is better, encoded with `−`.
// - `waste_intensity`   — kg of waste per € of revenue (formula
//                          multiplies tonnes × 1000 so the value sits
//                          in a readable range, ~0.005–0.05 instead of
//                          5e-6–5e-5 t/€). *Lower* is better, encoded
//                          with `−`.
//
// Seed values: 25 t/year (~70 kg/day for ~50 employees — typical
// light manufacturing), 60% diverted (Italian municipal collection
// already covers paper/plastic/glass; 60% reflects that baseline plus
// some shop-floor sorting), 4% hazardous (light manufacturing has
// some chemicals/oils but isn't a heavy emitter), 7% YoY reduction,
// no ISO 14001. With midpoint weights this lands around 59/100 — a
// solid circular-economy profile dragged down by the small hazardous
// fraction and the missing ISO 14001 (the narrative's "main lever").
const WASTE_MANAGEMENT_SEED: MetricConfig = {
  isMaterial: true,
  inputs: [
    {
      name: "t_total",
      type: "number",
      label: "Total waste generated (t/year)",
      nonNegative: true,
    },
    // VSME §38(b) requires the diverted figure split into recycling
    // and reuse. The two are distinct circular-economy signals — an
    // SME that recycles steel scrap (a recovery pathway) is in a
    // different position than one that returns wooden pallets to
    // suppliers (a reuse loop) — so the standard wants them
    // reported separately, even if both contribute to the same
    // `t_diverted` aggregate inside the score formula.
    {
      name: "t_recycled",
      type: "number",
      label: "Diverted to recycling (t/year)",
      nonNegative: true,
    },
    {
      name: "t_reused",
      type: "number",
      label: "Diverted to reuse (t/year)",
      nonNegative: true,
    },
    {
      name: "t_hazardous",
      type: "number",
      label: "Hazardous waste (t/year)",
      nonNegative: true,
    },
    {
      name: "t_previous",
      type: "number",
      label: "Previous year total (t/year)",
      nonNegative: true,
    },
    // `revenue_eur` resolved as a fact from Company Profile.
    {
      name: "iso_14001",
      type: "boolean",
      label: "ISO 14001 certification",
    },
  ],
  formula: `t_diverted = t_recycled + t_reused
t_non_hazardous = t_total - t_hazardous
recycle_share = t_diverted / t_total
hazardous_share = t_hazardous / t_total
reduction = (t_previous - t_total) / t_previous
waste_intensity = t_total * 1000 / revenue_eur

score = recycle_share + reduction + iso_14001 - hazardous_share - waste_intensity
report = t_total, t_non_hazardous, t_hazardous, t_recycled, t_reused, t_diverted, recycle_share, iso_14001`,
  narrative:
    "Waste figures are taken from the waste-transfer registers (registro di carico e scarico / FIR). About 60% is diverted from disposal through municipal and shop-floor separate collection — most of it via recycling streams (paper, plastic, metal scrap), a smaller share via reuse loops (wooden pallets returned to suppliers). The hazardous fraction is limited to oils and solvents. ISO 14001 certification is the main lever to formalise current practices.\n\nMaterial mass-flow (VSME §38(c), required for manufacturing): the production process consumes steel sheet (~120 t/year input), packaging cardboard (~5 t/year), and lubricants (~0.5 t/year). A structured material-flow table is planned for a future release; for now this figure lives in the narrative.",
  values: {
    t_total: 25,
    t_recycled: 13,
    t_reused: 2,
    t_hazardous: 1,
    t_previous: 27,
    iso_14001: false,
  },
  weights: {},
  // - recycle_share [0, 0.7]: 70% diverted is "excellent" for an SME
  //   (above that requires real circular-economy investment — closed
  //   loops with suppliers, take-back schemes).
  // - reduction [0, 0.1]: same scale as the other environmental
  //   seeds — 10% YoY is "excellent"; increases clamp to 0.
  // - iso_14001 [0, 1]: identity for the boolean.
  // - hazardous_share [0, 0.1]: 10% hazardous is the upper bound for
  //   light manufacturing (real chemical/electroplating SMEs sit
  //   higher and would warrant a sector-specific range). The `−`
  //   sign in the score expression inverts the contribution.
  // - waste_intensity [0.005, 0.05] kg/€: 0.005 is service-business
  //   territory (5 g of waste per € of revenue), 0.05 is heavy
  //   light-manufacturing. The `−` sign inverts the contribution.
  ranges: {
    recycle_share: { min: 0, max: 0.7 },
    reduction: { min: 0, max: 0.1 },
    iso_14001: { min: 0, max: 1 },
    hazardous_share: { min: 0, max: 0.1 },
    waste_intensity: { min: 0.005, max: 0.05 },
  },
};

// Seed for Human Resources — same Italian SME profile (~50
// employees, ~1.5M€ revenue, light manufacturing). GRI 401
// (Employment) / GRI 404 (Training & Education) / ESRS S1 (Own
// workforce) indicators.
//
// Diversity / inclusion deliberately *not* covered here — they live
// in the sibling `social/inclusivity` metric so the two pages don't
// double-count the same component.
//
// Variables — every entry contributes to the score with equal slider
// weight by default. Numeric ones land on their calibrated 0..100
// judgement range; booleans collapse the 0..1 endpoint pair, so `true`
// maps to 100% and `false` to 0% — that's the binary "have the lever /
// not" signal the narrative refers to.
// - `training_intensity`  — average training hours per employee per
//                            year. Higher is better.
// - `permanent_share`     — fraction of headcount on permanent
//                            contracts (vs fixed-term / agency).
//                            Higher is better — Italian labour market
//                            shorthand for job security.
// - `welfare_program`     — boolean: structured welfare/benefits
//                            programme beyond statutory minimum
//                            (meal vouchers, supplementary pension,
//                            health, smart-working policy, …).
// - `turnover_rate`       — voluntary leavers / total headcount over
//                            the year. *Lower* is better, encoded
//                            with `−` in the score expression.
//
// Seed values: 50 employees, 5 voluntary leavers (10% turnover —
// typical for Italian manufacturing SMEs, around the sector median),
// 800 training hours total → 16 h per employee (above the Italian
// SME average of ~10–15 h, below the "investing-in-people" mark of
// 30+), 42 permanent contracts (84% — typical IT manufacturing
// share), no formal welfare programme. With midpoint weights this
// lands around 46/100 — the permanent-contract share and turnover
// rate carry the score; the missing welfare programme contributes a
// 0-pt component, the narrative's "main planned improvement".
const HUMAN_RESOURCES_SEED: MetricConfig = {
  isMaterial: true,
  inputs: [
    // `total_employees` is consumed as a fact from Company Profile —
    // no local input here. Same pattern in every social/governance
    // seed that needs the headcount.
    {
      name: "voluntary_leavers",
      type: "number",
      label: "Voluntary leavers (year)",
      nonNegative: true,
    },
    {
      name: "training_hours_total",
      type: "number",
      label: "Total training hours delivered (year)",
      nonNegative: true,
    },
    {
      name: "permanent_contracts",
      type: "number",
      label: "Employees on permanent contracts",
      nonNegative: true,
    },
    {
      name: "welfare_program",
      type: "boolean",
      label: "Structured welfare / benefits programme",
    },
  ],
  formula: `turnover_rate = voluntary_leavers / total_employees
training_intensity = training_hours_total / total_employees
permanent_share = permanent_contracts / total_employees

score = training_intensity + permanent_share + welfare_program - turnover_rate
report = total_employees, permanent_contracts, training_hours_total, turnover_rate, welfare_program`,
  narrative:
    "Headcount and contract data come from the payroll system; training hours are logged per course by HR. 84% of staff hold permanent contracts and voluntary turnover sits at ~10%, in line with the sector. A structured welfare programme has not yet been introduced and is the main planned improvement.",
  values: {
    voluntary_leavers: 5,
    training_hours_total: 800,
    permanent_contracts: 42,
    welfare_program: false,
  },
  weights: {},
  // - training_intensity [0, 40] h/employee/year: 0 = no training,
  //   40 = "investing-in-people" territory (well above the Italian
  //   SME ~10–15 h average; the 40h ceiling tracks the legal
  //   minimum for many regulated roles, a reasonable "excellent" cap).
  // - permanent_share [0, 1]: identity for the fraction. 100% =
  //   all permanent, 0% = all temporary.
  // - welfare_program [0, 1]: identity for the boolean.
  // - turnover_rate [0, 0.25]: 0% = no voluntary departures, 25% =
  //   chronic retention problem (well above the typical Italian
  //   manufacturing SME rate of 10–15%). The `−` sign in the score
  //   expression inverts the contribution.
  ranges: {
    training_intensity: { min: 0, max: 40 },
    permanent_share: { min: 0, max: 1 },
    welfare_program: { min: 0, max: 1 },
    turnover_rate: { min: 0, max: 0.25 },
  },
};

// Seed for Inclusivity — same Italian SME profile (~50 employees,
// light manufacturing, historically male-dominated sector). GRI 405
// (Diversity & Equal Opportunity) / ESRS S1-9, S1-16 indicators.
//
// Variables — every entry contributes to the score with equal slider
// weight by default. Numeric ones land on their calibrated 0..100
// judgement range; booleans collapse the 0..1 endpoint pair, so `true`
// maps to 100% and `false` to 0% — that's the binary "have the lever /
// not" signal the narrative refers to.
// - `women_share`             — fraction of women in total headcount.
//                                Higher is better.
// - `women_leadership_share`  — fraction of women in leadership
//                                roles (managers + supervisors).
//                                Tracked separately from headcount
//                                because parity at entry doesn't
//                                imply parity at the top — the
//                                "glass ceiling" gap is what ESG
//                                ratings actually measure.
// - `disability_share`        — fraction of employees with
//                                disabilities. Italy's Legge 68/99
//                                mandates 7% for >50-employee
//                                companies, 2 people for 36–50.
// - `inclusive_policy`        — boolean: formal inclusion / equal
//                                opportunity policy beyond statutory
//                                minimum (anti-harassment training,
//                                accessibility plan, parental
//                                support, …).
// - `gender_pay_gap`          — adjusted gender pay gap as a fraction
//                                (e.g. 0.08 = women paid 8% less
//                                than men for comparable roles —
//                                ESRS S1-16 reporting basis). *Lower*
//                                is better, encoded with `−`.
//
// Seed values: 50 employees, 15 women (30% — typical for Italian
// light manufacturing), 10 leadership roles with 2 women (20%
// leadership share, the "glass ceiling" the ESG rating should flag),
// 2 employees with disabilities (4% — borderline-compliant for the
// 36–50 bracket, would fail the 7% mandate above 50), 8% gender pay
// gap (around the Italian manufacturing median), no formal inclusion
// policy. With midpoint weights this lands around 43/100 — workforce
// composition and pay-gap carry the score; leadership representation
// and the missing inclusion policy are the two biggest improvement
// levers, both visible as low-scoring components.
const INCLUSIVITY_SEED: MetricConfig = {
  isMaterial: true,
  inputs: [
    // `total_employees` resolved as a fact from Company Profile.
    {
      name: "women_total",
      type: "number",
      label: "Women in workforce",
      nonNegative: true,
    },
    {
      name: "leadership_count",
      type: "number",
      label: "Leadership roles (managers + supervisors)",
      nonNegative: true,
    },
    {
      name: "women_leadership",
      type: "number",
      label: "Women in leadership",
      nonNegative: true,
    },
    {
      name: "disabled_employees",
      type: "number",
      label: "Employees with disabilities",
      nonNegative: true,
    },
    {
      name: "gender_pay_gap",
      type: "number",
      label: "Adjusted gender pay gap (fraction, e.g. 0.08 = 8%)",
    },
    {
      name: "inclusive_policy",
      type: "boolean",
      label: "Formal inclusion / equal-opportunity policy",
    },
  ],
  formula: `women_share = women_total / total_employees
women_leadership_share = women_leadership / leadership_count
disability_share = disabled_employees / total_employees

score = women_share + women_leadership_share + disability_share + inclusive_policy - gender_pay_gap
report = women_share, women_leadership_share, disability_share, gender_pay_gap, inclusive_policy`,
  narrative:
    "Women make up 30% of the workforce but only 20% of leadership roles, reflecting the historically male-dominated manufacturing sector. The adjusted gender pay gap (~8%) is computed across comparable roles. No formal inclusion policy is in place yet, and disability employment is below the Legge 68/99 quota that applies above 50 employees.",
  values: {
    women_total: 15,
    leadership_count: 10,
    women_leadership: 2,
    disabled_employees: 2,
    gender_pay_gap: 0.08,
    inclusive_policy: false,
  },
  weights: {},
  // - women_share [0, 0.5]: 50% = parity, the natural 100% endpoint.
  //   The rating saturates above parity rather than rewarding
  //   over-representation — the goal is balance, not inversion.
  // - women_leadership_share [0, 0.5]: same parity logic for
  //   leadership.
  // - disability_share [0, 0.07]: Italy's Legge 68/99 quota for
  //   >50-employee companies is the natural 100% endpoint.
  // - inclusive_policy [0, 1]: identity for the boolean.
  // - gender_pay_gap [0, 0.2]: 0% = no gap (the goal), 20% = the
  //   upper bound where the rating saturates at the bad end.
  //   Italy's average sits around 5–10% adjusted; sectors above
  //   20% flag a structural problem rather than measurement noise.
  //   The `−` sign in the score expression inverts the contribution.
  ranges: {
    women_share: { min: 0, max: 0.5 },
    women_leadership_share: { min: 0, max: 0.5 },
    disability_share: { min: 0, max: 0.07 },
    inclusive_policy: { min: 0, max: 1 },
    gender_pay_gap: { min: 0, max: 0.2 },
  },
};

// Seed for Health and Safety — same Italian SME profile (~50
// employees, ~100k hours/year, light manufacturing). GRI 403
// (Occupational Health & Safety) / ESRS S1-14 indicators, framed
// against the D.Lgs. 81/08 baseline (mandatory safety training,
// risk assessment, RLS — Rappresentante dei Lavoratori per la
// Sicurezza).
//
// Variables — every entry contributes to the score with equal slider
// weight by default. Numeric ones land on their calibrated 0..100
// judgement range; booleans collapse the 0..1 endpoint pair, so `true`
// maps to 100% and `false` to 0% — that's the binary "have the lever /
// not" signal the narrative refers to.
// - `incident_rate`              — recordable incidents per million
//                                   hours worked (LTIFR — the EU
//                                   convention; multiply by 1e6 in
//                                   the formula so the value sits in
//                                   a readable range, ~5–30 instead
//                                   of 5e-6–3e-5). *Lower* is better,
//                                   encoded with `−`.
// - `lost_day_intensity`         — days lost to injury per employee
//                                   per year. *Lower* is better,
//                                   encoded with `−`.
// - `safety_training_intensity`  — hours of safety-specific training
//                                   per employee per year. Tracked
//                                   separately from HR's general
//                                   training because D.Lgs. 81/08
//                                   mandates a per-risk-class minimum
//                                   (4–16 h) and the materiality is
//                                   different. Higher is better.
// - `iso_45001`                  — boolean: ISO 45001 OHS management
//                                   certification. SMEs rarely have
//                                   it; clear improvement lever.
//
// Seed values: ~50 employees doing 100k hours/year (40h × 50 weeks ×
// 50 emp), 2 recordable incidents (LTIFR 20 — sector median for
// Italian light manufacturing), 30 lost days, 600 hours of safety
// training (12 h/employee — above the 8 h mandatory minimum for
// medium-risk roles), no ISO 45001. With midpoint weights this
// lands around 45/100 — held back by the average incident rate and
// the missing ISO 45001 (the narrative's "main lever to strengthen
// the management system").
const HEALTH_AND_SAFETY_SEED: MetricConfig = {
  isMaterial: true,
  inputs: [
    // `total_employees` resolved as a fact from Company Profile.
    {
      name: "hours_worked",
      type: "number",
      label: "Total hours worked (year)",
      nonNegative: true,
    },
    {
      name: "recordable_incidents",
      type: "number",
      label: "Recordable incidents (year)",
      nonNegative: true,
    },
    {
      name: "lost_days",
      type: "number",
      label: "Days lost to injury (year)",
      nonNegative: true,
    },
    {
      name: "safety_training_hours",
      type: "number",
      label: "Safety-specific training hours (year)",
      nonNegative: true,
    },
    {
      name: "iso_45001",
      type: "boolean",
      label: "ISO 45001 certification",
    },
  ],
  formula: `incident_rate = recordable_incidents / hours_worked * 1000000
lost_day_intensity = lost_days / total_employees
safety_training_intensity = safety_training_hours / total_employees

score = safety_training_intensity + iso_45001 - incident_rate - lost_day_intensity
report = recordable_incidents, incident_rate, lost_days, safety_training_intensity, iso_45001`,
  narrative:
    "Incident and lost-day figures come from the mandatory injury register kept under D.Lgs. 81/08. Two recordable incidents occurred during the year (LTIFR ~20, around the sector median); safety training averages 12 hours per employee, above the statutory minimum. ISO 45001 certification is the main lever to strengthen the management system.",
  values: {
    hours_worked: 100000,
    recordable_incidents: 2,
    lost_days: 30,
    safety_training_hours: 600,
    iso_45001: false,
  },
  weights: {},
  // - safety_training_intensity [0, 16] h/employee/year: D.Lgs.
  //   81/08 caps mandatory training at 16 h for high-risk roles —
  //   a reasonable "excellent" ceiling for light manufacturing.
  //   0 would be illegal; the rating just saturates at the bad end.
  // - iso_45001 [0, 1]: identity for the boolean.
  // - incident_rate [0, 30] per million hours: 0 = no incidents,
  //   30 ≈ Italian manufacturing-sector average for LTIFR. The `−`
  //   sign in the score expression inverts the contribution.
  // - lost_day_intensity [0, 2] days/employee/year: 0 = none, 2 =
  //   serious problem (a workforce losing 100 person-days/year is
  //   either chronic injury or a major event). The `−` sign
  //   inverts the contribution.
  ranges: {
    safety_training_intensity: { min: 0, max: 16 },
    iso_45001: { min: 0, max: 1 },
    incident_rate: { min: 0, max: 30 },
    lost_day_intensity: { min: 0, max: 2 },
  },
};

// Seed for CDA (Consiglio di Amministrazione — Board of Directors) —
// same Italian SME profile (~50 employees, family-controlled, not
// listed). GRI 2-9..2-21 (Governance) / ESRS G1 indicators, framed
// against the Italian regulatory landscape: Codice di Autodisciplina
// for independence, Legge Golfo-Mosca / 120/2011 for gender quotas
// (binding only for listed and state-controlled companies — non-listed
// SMEs are evaluated against the *recommendation*, not the mandate).
//
// Variables — every entry contributes to the score with equal slider
// weight by default. Numeric ones land on their calibrated 0..100
// judgement range; booleans collapse the 0..1 endpoint pair, so `true`
// maps to 100% and `false` to 0% — that's the binary "have the lever /
// not" signal the narrative refers to.
// - `independence_share`     — fraction of independent directors.
//                               Higher is better.
// - `women_share`            — fraction of women on the board.
//                               Higher is better.
// - `board_meetings`         — board meetings held per year. Higher
//                               is better — a board meeting twice a
//                               year is a rubber-stamp; 12+ signals
//                               active oversight.
// - `ceo_chair_separated`    — boolean: CEO and Chairman are
//                               distinct people. Joint roles are the
//                               default in family-controlled SMEs and
//                               a recurring weakness in ESG ratings.
//
// Audit committee, conflict-of-interest disclosures, and
// whistleblowing channels deliberately *not* covered here — they
// live in the sibling `governance/ethics-and-compliance` metric to
// avoid double-counting.
//
// Seed values: 5-member board (typical SRL), 1 independent (20% —
// usually a friendly external advisor), 1 woman (20% — well below
// the listed-company benchmark), 5 meetings/year, CEO and Chair
// overlapping (the founder holds both roles — the most common
// Italian SME pattern). With midpoint weights this lands around
// 36/100 — governance is the area where Italian SMEs typically
// score lowest, and the seed reflects that honestly. The narrative's
// "highest-impact improvement" (separating CEO and Chair) shows up
// as a 0-pt component pulling the average down.
const CDA_SEED: MetricConfig = {
  isMaterial: true,
  inputs: [
    {
      name: "board_size",
      type: "number",
      label: "Board members (total)",
      nonNegative: true,
    },
    {
      name: "independent_directors",
      type: "number",
      label: "Independent directors",
      nonNegative: true,
    },
    {
      name: "women_directors",
      type: "number",
      label: "Women on the board",
      nonNegative: true,
    },
    {
      name: "board_meetings",
      type: "number",
      label: "Board meetings per year",
      nonNegative: true,
    },
    {
      name: "ceo_chair_separated",
      type: "boolean",
      label: "CEO and Chairman are different people",
    },
  ],
  formula: `independence_share = independent_directors / board_size
women_share = women_directors / board_size

score = independence_share + women_share + board_meetings + ceo_chair_separated
report = board_size, independence_share, women_share, board_meetings, ceo_chair_separated`,
  narrative:
    "The board has five members, typical for a family-controlled S.r.l., with one independent director and one woman; it met five times during the year. The CEO and Chair roles are currently held by the same person — separating them is the highest-impact governance improvement identified.",
  values: {
    board_size: 5,
    independent_directors: 1,
    women_directors: 1,
    board_meetings: 5,
    ceo_chair_separated: false,
  },
  weights: {},
  // - independence_share [0, 0.4]: the Italian Codice di
  //   Autodisciplina recommends ≥1/3 independent for non-listed
  //   companies (≥1/2 for listed). 40% is set as the "excellent"
  //   ceiling for the SME context — anything above that is rare and
  //   the rating saturates.
  // - women_share [0, 0.4]: Legge Golfo-Mosca / 120/2011 mandates
  //   40% gender balance for listed and state-controlled boards.
  //   Used as the recommendation benchmark for non-listed SMEs.
  // - board_meetings [0, 12]: 0–1 meetings = nominal/dormant board,
  //   12 = monthly cadence (active oversight). Above that the
  //   marginal benefit drops off, so the rating saturates.
  // - ceo_chair_separated [0, 1]: identity for the boolean.
  ranges: {
    independence_share: { min: 0, max: 0.4 },
    women_share: { min: 0, max: 0.4 },
    board_meetings: { min: 0, max: 12 },
    ceo_chair_separated: { min: 0, max: 1 },
  },
};

// Seed for Ethics and Compliance — same Italian SME profile (~50
// employees). GRI 205 (Anti-corruption) / GRI 2-23..2-27 (Policy
// commitments & complaint mechanisms) / ESRS G1 (Business conduct)
// indicators, framed against the Italian compliance landscape:
// D.Lgs. 231/2001 (corporate liability — the "Modello 231" is the
// signal control framework), D.Lgs. 24/2023 implementing EU
// Directive 2019/1937 (whistleblowing — mandatory for >50-employee
// companies since Dec 2023).
//
// Variables — every entry contributes to the score with equal slider
// weight by default. Numeric ones land on their calibrated 0..100
// judgement range; booleans collapse the 0..1 endpoint pair, so `true`
// maps to 100% and `false` to 0% — that's the binary "have the lever /
// not" signal the narrative refers to.
// - `code_of_ethics`               — boolean: written code of ethics
//                                     adopted and disseminated. The
//                                     entry-level governance control.
// - `model_231`                    — boolean: D.Lgs. 231/2001
//                                     organisational model adopted.
//                                     Optional for SMEs but the
//                                     single biggest signal of due
//                                     diligence — large customers
//                                     increasingly require it.
// - `whistleblowing_channel`       — boolean: D.Lgs. 24/2023
//                                     internal reporting channel in
//                                     place. Mandatory above 50
//                                     employees; SMEs at the
//                                     threshold often implement it
//                                     proactively.
// - `compliance_training_intensity` — anti-corruption / compliance
//                                     training hours per employee
//                                     per year. Higher is better.
// - `compliance_violations`        — documented sanctions / fines /
//                                     formal compliance findings in
//                                     the year. *Lower* is better,
//                                     encoded with `−`.
//
// Seed values: an SME just past the 50-employee threshold that has
// implemented the basics (codice etico, whistleblowing) but not the
// heavier Modello 231, with minimal compliance training (1 h per
// employee — the "we did the mandatory briefing" floor) and no
// documented violations. With midpoint weights this lands around
// 65/100 — three of the five components score 100% (codice etico in
// place, whistleblowing channel in place, clean violations record);
// minimal compliance training and the missing Modello 231 are the
// drag, the latter being the narrative's "main planned step".
const ETHICS_AND_COMPLIANCE_SEED: MetricConfig = {
  isMaterial: true,
  inputs: [
    // `total_employees` resolved as a fact from Company Profile.
    {
      name: "compliance_training_hours",
      type: "number",
      label: "Anti-corruption / compliance training hours (year)",
      nonNegative: true,
    },
    {
      name: "compliance_violations",
      type: "number",
      label: "Documented violations / sanctions (year)",
      nonNegative: true,
    },
    {
      name: "code_of_ethics",
      type: "boolean",
      label: "Written code of ethics in force",
    },
    {
      name: "model_231",
      type: "boolean",
      label: "Modello 231 adopted (D.Lgs. 231/2001)",
    },
    {
      name: "whistleblowing_channel",
      type: "boolean",
      label: "Whistleblowing channel in place (D.Lgs. 24/2023)",
    },
  ],
  formula: `compliance_training_intensity = compliance_training_hours / total_employees

score = code_of_ethics + model_231 + whistleblowing_channel + compliance_training_intensity - compliance_violations
report = code_of_ethics, model_231, whistleblowing_channel, compliance_violations`,
  narrative:
    "A code of ethics and a whistleblowing channel (D.Lgs. 24/2023) are in place, the latter implemented on crossing the 50-employee threshold; no compliance violations were recorded during the year. The Modello 231 organisational model has not been adopted yet — increasingly requested by large customers, it is the main planned step.",
  values: {
    compliance_training_hours: 50,
    compliance_violations: 0,
    code_of_ethics: true,
    model_231: false,
    whistleblowing_channel: true,
  },
  weights: {},
  // - code_of_ethics, model_231, whistleblowing_channel [0, 1]:
  //   identity for the booleans.
  // - compliance_training_intensity [0, 4] h/employee/year: 0 =
  //   nothing, 4 = a meaningful annual programme (compliance topics
  //   don't need the volume that safety training does — half a day
  //   per year is already substantive).
  // - compliance_violations [0, 3]: 0 = clean year, 3 = chronic
  //   pattern (one-off fines happen even to compliant companies; a
  //   sustained run of three signals a structural issue). The `−`
  //   sign in the score expression inverts the contribution.
  ranges: {
    code_of_ethics: { min: 0, max: 1 },
    model_231: { min: 0, max: 1 },
    whistleblowing_channel: { min: 0, max: 1 },
    compliance_training_intensity: { min: 0, max: 4 },
    compliance_violations: { min: 0, max: 3 },
  },
};

const ENERGY_CONSUMPTION_SEED: MetricConfig = {
  isMaterial: true,
  // The four cells of the VSME §29 energy table — Electricity ×
  // Fuels by Renewable × Non-renewable. Split out as four distinct
  // inputs (rather than a single `kwh_total` + `kwh_renewable` pair)
  // so the standard's required 2×2 disclosure can be reconstructed
  // without lossy aggregation. The grand-total / row-total /
  // column-total are derived in the formula below; the editor and
  // the report read those as computed values, never as user input.
  // Utility bills natively report kWh — the report applies the
  // ÷1000 conversion to MWh required by §29 at display time.
  inputs: [
    {
      name: "electricity_renewable_kwh",
      type: "number",
      label: "Electricity — renewable (kWh/year)",
      nonNegative: true,
    },
    {
      name: "electricity_non_renewable_kwh",
      type: "number",
      label: "Electricity — non-renewable (kWh/year)",
      nonNegative: true,
    },
    {
      name: "fuels_renewable_kwh",
      type: "number",
      label: "Fuels — renewable (kWh/year)",
      nonNegative: true,
    },
    {
      name: "fuels_non_renewable_kwh",
      type: "number",
      label: "Fuels — non-renewable (kWh/year)",
      nonNegative: true,
    },
    {
      name: "kwh_previous",
      type: "number",
      label: "Previous year total consumption (kWh/year)",
      nonNegative: true,
    },
    // `revenue_eur` resolved as a fact from Company Profile.
    {
      name: "iso_50001",
      type: "boolean",
      label: "ISO 50001 certification",
    },
  ],
  // The downstream score components (`renewable_share`, `reduction`,
  // `energy_intensity`) keep the same names and the same scale they
  // had in the kwh_total / kwh_renewable shape, so the existing
  // `ranges` calibration (0..1 fraction, 0..0.1 reduction, 0.05..0.3
  // intensity) still applies and the metric's overall rating reads
  // exactly the same for an equivalent input. The four split cells
  // and the row totals also surface in `report = …` so the Reporting
  // CSRD's §29 table renderer (read from `config.values`) and the
  // generic "Disclosure figures" list both have the data they need.
  formula: `electricity_total = electricity_renewable_kwh + electricity_non_renewable_kwh
fuels_total = fuels_renewable_kwh + fuels_non_renewable_kwh
kwh_total = electricity_total + fuels_total
renewable_total = electricity_renewable_kwh + fuels_renewable_kwh
renewable_share = renewable_total / kwh_total
reduction = (kwh_previous - kwh_total) / kwh_previous
energy_intensity = kwh_total / revenue_eur

score = renewable_share + reduction + iso_50001 - energy_intensity
report = electricity_renewable_kwh, electricity_non_renewable_kwh, fuels_renewable_kwh, fuels_non_renewable_kwh, electricity_total, fuels_total, kwh_total, renewable_share, energy_intensity, iso_50001`,
  narrative:
    "Energy consumption is split between electricity (drawn from the grid against monthly utility invoices) and fuels (mainly natural gas for space heating; a small fleet contributes marginally). Renewable electricity is backed by a Guarantee-of-Origin supply contract — the entire renewable share lives in that column. The ~7% year-on-year drop follows a 2024 LED relamping of the production hall. ISO 50001 is not yet in place and is the main improvement lever identified for the next reporting cycle.",
  values: {
    electricity_renewable_kwh: 60000,
    electricity_non_renewable_kwh: 90000,
    fuels_renewable_kwh: 0,
    fuels_non_renewable_kwh: 50000,
    kwh_previous: 215000,
    iso_50001: false,
  },
  weights: {},
  // Per-component judgement scales calibrated for the SME context:
  // - renewable_share [0, 1]: identity for the fraction.
  // - reduction [0, 0.1]: 10% YoY reduction is "excellent" for an
  //   SME (sustained YoY drops above this are rare without major
  //   retrofit projects). A negative reduction (consumption up)
  //   clamps to 0%.
  // - iso_50001 [0, 1]: identity for the boolean.
  // - energy_intensity [0.05, 0.3] kWh/€: 0.05 is "world-class
  //   efficient" for light manufacturing/services, 0.3 is
  //   "definitely too consumption-heavy". The `−` sign in the score
  //   expression inverts the contribution so the lower endpoint
  //   reads as the high-rating one.
  ranges: {
    renewable_share: { min: 0, max: 1 },
    reduction: { min: 0, max: 0.1 },
    iso_50001: { min: 0, max: 1 },
    energy_intensity: { min: 0.05, max: 0.3 },
  },
};

const EMPTY_CONFIG: MetricConfig = {
  isMaterial: true,
  inputs: [],
  formula: "",
  values: {},
  weights: {},
  ranges: {},
};

// Seeds for ESRS topics that the Italian light-manufacturing SME
// profile defaults to "not material" — but with a *full* editor body
// pre-filled, not an empty shell. The user who flips the switch from
// "not material" to "material" lands on a populated assessment they
// can adjust, instead of a blank form they have to design from
// scratch. The reasons are written from the SME perspective; a
// services company or a chemicals company would flip a different
// subset, but they too get a starting point rather than nothing.

// ESRS E2 — air/water/soil pollution, REACH SVHC use, regulatory
// violations. Light manufacturing typically has modest VOC emissions
// (solvents, cleaning), some wastewater that may or may not be
// pre-treated, and minimal hazardous substance use.
const POLLUTION_SEED: MetricConfig = {
  isMaterial: false,
  notMaterialReason:
    "Not material: light manufacturing, no significant emissions to air, water, or soil reported under E-PRTR thresholds.",
  inputs: [
    {
      name: "voc_kg",
      type: "number",
      label: "VOC emissions to air (kg/year)",
      nonNegative: true,
    },
    {
      name: "wastewater_m3",
      type: "number",
      label: "Wastewater discharged (m³/year)",
      nonNegative: true,
    },
    {
      name: "wastewater_treated_m3",
      type: "number",
      label: "Wastewater pre-treated before discharge (m³/year)",
      nonNegative: true,
    },
    {
      name: "svhc_substances_count",
      type: "number",
      label: "REACH SVHC substances in use (count)",
      nonNegative: true,
    },
    {
      name: "pollution_violations",
      type: "number",
      label: "Documented pollution-related sanctions (year)",
      nonNegative: true,
    },
    // `revenue_eur` resolved as a fact from Company Profile.
  ],
  formula: `voc_intensity = voc_kg / revenue_eur * 1000
treated_share = wastewater_treated_m3 / wastewater_m3

score = treated_share - voc_intensity - svhc_substances_count - pollution_violations
report = voc_kg, treated_share, svhc_substances_count, pollution_violations`,
  narrative:
    "VOC emissions arise from solvents and cleaning agents and are estimated from purchase records. About 80% of wastewater receives basic pre-treatment before discharge to the municipal network; one REACH SVHC substance is in use and no pollution-related sanctions were recorded. Quantities remain below E-PRTR reporting thresholds.",
  values: {
    voc_kg: 100,
    wastewater_m3: 1500,
    wastewater_treated_m3: 1200,
    svhc_substances_count: 1,
    pollution_violations: 0,
  },
  weights: {},
  ranges: {
    treated_share: { min: 0, max: 1 },
    voc_intensity: { min: 0, max: 0.3 },
    svhc_substances_count: { min: 0, max: 5 },
    pollution_violations: { min: 0, max: 3 },
  },
};

// ESRS E4 — biodiversity & ecosystems. For a small industrial site
// the meaningful dimensions are land use intensity (sealed vs
// permeable area), distance from protected areas, and presence of
// any biodiversity-positive practice.
const BIODIVERSITY_SEED: MetricConfig = {
  isMaterial: false,
  notMaterialReason:
    "Not material: operations confined to existing industrial premises, no land use in or near protected areas.",
  inputs: [
    {
      name: "site_area_m2",
      type: "number",
      label: "Total site area (m²)",
      nonNegative: true,
    },
    {
      name: "green_area_m2",
      type: "number",
      label: "Permeable / vegetated area (m²)",
      nonNegative: true,
    },
    {
      name: "nearest_protected_km",
      type: "number",
      label: "Distance to nearest protected area (km)",
      nonNegative: true,
    },
    {
      name: "biodiversity_plan",
      type: "boolean",
      label: "Formal biodiversity action plan",
    },
  ],
  formula: `green_share = green_area_m2 / site_area_m2

score = green_share + nearest_protected_km + biodiversity_plan
report = site_area_m2, green_area_m2, green_share, nearest_protected_km, biodiversity_plan`,
  narrative:
    "Operations are confined to an existing industrial plot; about 20% of the site area is permeable or vegetated. The nearest protected area (Natura 2000) lies roughly 8 km away, so direct ecological impact is limited. No formal biodiversity action plan has been adopted.",
  values: {
    site_area_m2: 3000,
    green_area_m2: 600,
    nearest_protected_km: 8,
    biodiversity_plan: false,
  },
  weights: {},
  // - green_share [0, 0.4]: 40% permeable area is "excellent" for
  //   an industrial site (above that requires real green-roof or
  //   bioswale investment).
  // - nearest_protected_km [0, 5]: 5+ km from a Natura 2000 / IUCN
  //   protected area is the threshold above which direct ecological
  //   risk is considered low; the rating saturates there.
  // - biodiversity_plan [0, 1]: identity for the boolean.
  ranges: {
    green_share: { min: 0, max: 0.4 },
    nearest_protected_km: { min: 0, max: 5 },
    biodiversity_plan: { min: 0, max: 1 },
  },
};

// VSME C3 — GHG reduction targets and climate transition. Scored on the
// concrete signals of commitment: an absolute Scope 1+2 reduction
// target, progress towards it, a forward-looking horizon, and the
// presence of a transition plan for high-impact-sector undertakings.
const GHG_TARGETS_SEED: MetricConfig = {
  isMaterial: true,
  inputs: [
    {
      name: "baseline_tco2",
      type: "number",
      label: "Baseline year emissions (tCO₂eq)",
      nonNegative: true,
    },
    {
      name: "target_tco2",
      type: "number",
      label: "Target year emissions (tCO₂eq, Scope 1+2)",
      nonNegative: true,
    },
    {
      name: "current_tco2",
      type: "number",
      label: "Latest year emissions (tCO₂eq, Scope 1+2)",
      nonNegative: true,
    },
    {
      name: "years_to_target",
      type: "number",
      label: "Years remaining until target",
      nonNegative: true,
    },
    {
      name: "transition_plan",
      type: "boolean",
      label: "Climate transition plan adopted",
    },
    {
      name: "sbti_aligned",
      type: "boolean",
      label: "Target aligned with SBTi / 1.5°C trajectory",
    },
  ],
  formula: `target_ambition = (baseline_tco2 - target_tco2) / baseline_tco2
progress = (baseline_tco2 - current_tco2) / (baseline_tco2 - target_tco2)

score = target_ambition + progress + transition_plan + sbti_aligned
report = baseline_tco2, target_tco2, current_tco2, target_ambition, progress, years_to_target, transition_plan, sbti_aligned`,
  narrative:
    "An absolute Scope 1+2 reduction target has been set against a 2022 baseline. Roughly a third of the planned reduction has been delivered to date; no formal transition plan has been adopted yet, and the target is not formally SBTi-validated.",
  values: {
    baseline_tco2: 105,
    target_tco2: 60,
    current_tco2: 90,
    years_to_target: 6,
    transition_plan: false,
    sbti_aligned: false,
  },
  weights: {},
  // - target_ambition [0, 0.5]: a 50% absolute cut against baseline
  //   is "excellent" SME ambition; below 10% the target is cosmetic.
  // - progress [0, 1]: 0 = no progress yet, 1 = target already met.
  // - transition_plan, sbti_aligned [0, 1]: identity for the booleans.
  ranges: {
    target_ambition: { min: 0, max: 0.5 },
    progress: { min: 0, max: 1 },
    transition_plan: { min: 0, max: 1 },
    sbti_aligned: { min: 0, max: 1 },
  },
};

// VSME C4 — climate-related physical and transition risks. Scored on
// whether the undertaking has identified hazards, assessed exposure,
// and started adaptation actions. The bare presence of an assessment
// is the dominant signal at the SME level; sophistication of the
// methodology is out of scope here.
const CLIMATE_RISKS_SEED: MetricConfig = {
  isMaterial: true,
  inputs: [
    {
      name: "risks_identified",
      type: "boolean",
      label: "Climate hazards and transition events identified",
    },
    {
      name: "exposure_assessed",
      type: "boolean",
      label: "Exposure & sensitivity of assets/activities assessed",
    },
    {
      name: "adaptation_actions",
      type: "boolean",
      label: "Adaptation actions taken or planned",
    },
    {
      name: "high_risk_count",
      type: "number",
      label: "Risks rated 'high' (count)",
      nonNegative: true,
    },
    {
      name: "medium_risk_count",
      type: "number",
      label: "Risks rated 'medium' (count)",
      nonNegative: true,
    },
    {
      name: "low_risk_count",
      type: "number",
      label: "Risks rated 'low' (count)",
      nonNegative: true,
    },
    {
      name: "horizon_years",
      type: "number",
      label: "Longest assessment horizon (years)",
      nonNegative: true,
    },
  ],
  formula: `total_risks = high_risk_count + medium_risk_count + low_risk_count
weighted_risk = (high_risk_count * 3 + medium_risk_count * 1) / 3

score = risks_identified + exposure_assessed + adaptation_actions - weighted_risk
report = risks_identified, exposure_assessed, adaptation_actions, total_risks, high_risk_count, medium_risk_count, horizon_years`,
  narrative:
    "A first-pass climate risk screening identified physical hazards (heatwaves, intense rainfall) and transition exposures (energy prices, customer decarbonisation demands). Exposure has been mapped to the production site and main customers; one risk is currently rated 'high' and two 'medium'. Adaptation actions are at the planning stage.",
  values: {
    risks_identified: true,
    exposure_assessed: true,
    adaptation_actions: false,
    high_risk_count: 1,
    medium_risk_count: 2,
    low_risk_count: 3,
    horizon_years: 10,
  },
  weights: {},
  // - risks_identified / exposure_assessed / adaptation_actions [0, 1]:
  //   identity for the booleans — each is a step on the maturity
  //   ladder.
  // - weighted_risk [0, 3]: high-risk-equivalent count. 3 means a
  //   single high or three medium risks; above that suggests
  //   significant unmanaged climate exposure.
  ranges: {
    risks_identified: { min: 0, max: 1 },
    exposure_assessed: { min: 0, max: 1 },
    adaptation_actions: { min: 0, max: 1 },
    weighted_risk: { min: 0, max: 3 },
  },
};

// VSME B10 — workforce remuneration, collective bargaining and
// training. Distinct from B8 (Workforce general) and C5 (Diversity &
// Inclusion): B10 is specifically the *pay & training* compliance
// trio that VSME treats as Basic-module mandatory disclosure for SMEs.
const PAY_AND_TRAINING_SEED: MetricConfig = {
  isMaterial: true,
  inputs: [
    // `total_employees` resolved as a fact from Company Profile.
    {
      name: "above_minimum_wage",
      type: "boolean",
      label: "All employees paid at or above national minimum wage",
    },
    {
      name: "gender_pay_gap",
      type: "number",
      label: "Unadjusted gender pay gap (fraction, e.g. 0.08 = 8%)",
    },
    {
      name: "collective_bargaining_covered",
      type: "number",
      label: "Employees covered by collective bargaining agreements",
      nonNegative: true,
    },
    {
      name: "training_hours_women",
      type: "number",
      label: "Training hours delivered to women (year, total)",
      nonNegative: true,
    },
    {
      name: "training_hours_men",
      type: "number",
      label: "Training hours delivered to men (year, total)",
      nonNegative: true,
    },
    {
      name: "women_total",
      type: "number",
      label: "Women in workforce (headcount)",
      nonNegative: true,
    },
  ],
  formula: `bargaining_share = collective_bargaining_covered / total_employees
men_total = total_employees - women_total
training_per_woman = training_hours_women / women_total
training_per_man = training_hours_men / men_total
avg_training_hours = (training_hours_women + training_hours_men) / total_employees

score = above_minimum_wage + bargaining_share + avg_training_hours - gender_pay_gap
report = above_minimum_wage, gender_pay_gap, bargaining_share, training_per_woman, training_per_man, avg_training_hours`,
  narrative:
    "All employees are paid at or above the national minimum wage set by the applicable CCNL. Collective bargaining coverage is full thanks to the sector agreement; the unadjusted gender pay gap sits around 8%. Average training delivered is in line with the sector — slightly higher for men due to the historical workforce composition.",
  values: {
    above_minimum_wage: true,
    gender_pay_gap: 0.08,
    collective_bargaining_covered: 50,
    training_hours_women: 220,
    training_hours_men: 580,
    women_total: 15,
  },
  weights: {},
  // - above_minimum_wage [0, 1]: identity. Below minimum wage is
  //   illegal; the lever lives in the gender_pay_gap field.
  // - bargaining_share [0, 1]: identity. CCNL coverage in Italy is
  //   structurally high, hence the natural ceiling.
  // - avg_training_hours [0, 40]: 0 = no training, 40 = "investing-
  //   in-people" cap matching the HR seed's training_intensity scale.
  // - gender_pay_gap [0, 0.2]: same scale as the Inclusivity seed —
  //   20% is the upper bound where the rating saturates at the bad end.
  ranges: {
    above_minimum_wage: { min: 0, max: 1 },
    bargaining_share: { min: 0, max: 1 },
    avg_training_hours: { min: 0, max: 40 },
    gender_pay_gap: { min: 0, max: 0.2 },
  },
};

// VSME C6 — human rights policies and processes covering the
// undertaking's own workforce. Yes/no maturity ladder with a
// complaints-handling check: the question is whether a written
// commitment exists and what it covers, not the volume of incidents
// (that lives in C7).
const HUMAN_RIGHTS_POLICIES_SEED: MetricConfig = {
  isMaterial: true,
  inputs: [
    {
      name: "policy_in_force",
      type: "boolean",
      label: "Code of conduct or human-rights policy adopted",
    },
    {
      name: "covers_child_labour",
      type: "boolean",
      label: "Policy covers child labour",
    },
    {
      name: "covers_forced_labour",
      type: "boolean",
      label: "Policy covers forced labour",
    },
    {
      name: "covers_human_trafficking",
      type: "boolean",
      label: "Policy covers human trafficking",
    },
    {
      name: "covers_discrimination",
      type: "boolean",
      label: "Policy covers discrimination",
    },
    {
      name: "covers_accident_prevention",
      type: "boolean",
      label: "Policy covers accident prevention",
    },
    {
      name: "complaints_mechanism",
      type: "boolean",
      label: "Complaints-handling mechanism in place",
    },
  ],
  formula: `coverage = (covers_child_labour + covers_forced_labour + covers_human_trafficking + covers_discrimination + covers_accident_prevention) / 5

score = policy_in_force + coverage + complaints_mechanism
report = policy_in_force, covers_child_labour, covers_forced_labour, covers_human_trafficking, covers_discrimination, covers_accident_prevention, complaints_mechanism, coverage`,
  narrative:
    "A code of conduct is in force and covers the four core topics (child labour, forced labour, human trafficking, discrimination). Accident prevention is addressed in the separate D.Lgs. 81/08 framework rather than the code itself. A formal complaints-handling mechanism is provided through the whistleblowing channel.",
  values: {
    policy_in_force: true,
    covers_child_labour: true,
    covers_forced_labour: true,
    covers_human_trafficking: true,
    covers_discrimination: true,
    covers_accident_prevention: false,
    complaints_mechanism: true,
  },
  weights: {},
  // - policy_in_force, complaints_mechanism [0, 1]: identity for the
  //   boolean headline gates.
  // - coverage [0, 1]: average of the five topical coverage flags.
  ranges: {
    policy_in_force: { min: 0, max: 1 },
    coverage: { min: 0, max: 1 },
    complaints_mechanism: { min: 0, max: 1 },
  },
};

// VSME C7 — confirmed severe human rights incidents in the
// undertaking's own workforce and value chain. Lower is better; a
// clean year is the goal, any confirmed incident counts heavily. This
// is where the previous standalone Value Chain Workers / Affected
// Communities / Consumers & End-users metrics collapse into the VSME
// reading.
const HUMAN_RIGHTS_INCIDENTS_SEED: MetricConfig = {
  isMaterial: true,
  inputs: [
    {
      name: "own_workforce_incidents",
      type: "number",
      label: "Confirmed incidents in own workforce (year)",
      nonNegative: true,
    },
    {
      name: "value_chain_incidents",
      type: "number",
      label: "Confirmed incidents in value chain workers (year)",
      nonNegative: true,
    },
    {
      name: "community_incidents",
      type: "number",
      label: "Confirmed incidents involving affected communities (year)",
      nonNegative: true,
    },
    {
      name: "consumer_incidents",
      type: "number",
      label: "Confirmed incidents involving consumers / end-users (year)",
      nonNegative: true,
    },
    {
      name: "remediation_actions",
      type: "boolean",
      label: "Remediation actions taken for any confirmed incidents",
    },
  ],
  formula: `total_incidents = own_workforce_incidents + value_chain_incidents + community_incidents + consumer_incidents

score = remediation_actions - total_incidents
report = own_workforce_incidents, value_chain_incidents, community_incidents, consumer_incidents, total_incidents, remediation_actions`,
  narrative:
    "No confirmed severe human rights incidents have been recorded in the reporting period, in the own workforce or in known value-chain tiers. A remediation protocol is in place should any incident be confirmed in the future.",
  values: {
    own_workforce_incidents: 0,
    value_chain_incidents: 0,
    community_incidents: 0,
    consumer_incidents: 0,
    remediation_actions: true,
  },
  weights: {},
  // - remediation_actions [0, 1]: identity for the boolean.
  // - total_incidents [0, 3]: 0 = clean year (the goal), 3 = a
  //   pattern that demands structural action. The `−` sign in the
  //   score expression inverts the contribution.
  ranges: {
    remediation_actions: { min: 0, max: 1 },
    total_incidents: { min: 0, max: 3 },
  },
};

// VSME C8 — revenues from controversial sectors and exclusion from
// EU reference benchmarks aligned with the Paris Agreement. Lower
// revenue share in any of the listed sectors is better; default seed
// is "no exposure" because most Italian light-manufacturing SMEs
// don't operate in these sectors.
const CONTROVERSIAL_SECTORS_SEED: MetricConfig = {
  isMaterial: true,
  inputs: [
    // `revenue_eur` resolved as a fact from Company Profile.
    {
      name: "rev_controversial_weapons",
      type: "number",
      label: "Revenue from controversial weapons (€)",
      nonNegative: true,
    },
    {
      name: "rev_tobacco",
      type: "number",
      label: "Revenue from tobacco cultivation / production (€)",
      nonNegative: true,
    },
    {
      name: "rev_fossil_fuel",
      type: "number",
      label: "Revenue from fossil fuel sector (€)",
      nonNegative: true,
    },
    {
      name: "rev_pesticides",
      type: "number",
      label: "Revenue from pesticide / agrochemical manufacturing (€)",
      nonNegative: true,
    },
    {
      name: "eu_benchmark_excluded",
      type: "boolean",
      label: "Excluded from EU Paris-aligned reference benchmarks",
    },
  ],
  formula: `controversial_revenue = rev_controversial_weapons + rev_tobacco + rev_fossil_fuel + rev_pesticides
controversial_share = controversial_revenue / revenue_eur

score = -controversial_share - eu_benchmark_excluded
report = rev_controversial_weapons, rev_tobacco, rev_fossil_fuel, rev_pesticides, controversial_share, eu_benchmark_excluded`,
  narrative:
    "The undertaking does not derive revenue from controversial weapons, tobacco, fossil fuels or agrochemicals, and is not subject to any EU Paris-aligned benchmark exclusion. This disclosure is provided proactively to support due-diligence requests from banks and large customers.",
  values: {
    rev_controversial_weapons: 0,
    rev_tobacco: 0,
    rev_fossil_fuel: 0,
    rev_pesticides: 0,
    eu_benchmark_excluded: false,
  },
  weights: {},
  // - controversial_share [0, 1]: identity. 0 = no exposure (the
  //   goal), 1 = the entire revenue comes from listed sectors. The
  //   `−` sign in the score expression inverts the contribution.
  // - eu_benchmark_excluded [0, 1]: identity for the boolean; `−`
  //   sign because exclusion is the bad-end signal.
  ranges: {
    controversial_share: { min: 0, max: 1 },
    eu_benchmark_excluded: { min: 0, max: 1 },
  },
};

// VSME B1 — basis for preparation / company profile. A disclosure
// entry: captured and printed, but excluded from the materiality
// rating because the data here identifies the undertaking rather than
// measuring its performance.
//
// The inputs cover only the short, structured identifiers the editor
// renders cleanly (legal form, NACE, headcount, turnover, country, a
// few yes/no flags). The free-form material — site geolocations, the
// list of subsidiaries when consolidated, the certifications held, and
// any classified/sensitive omissions — lives in the narrative textarea
// where paragraphs and lists actually fit. The "formula" is a no-op
// (`score = 0`) kept only so the metric editor's evaluation pipeline
// doesn't choke; the Reporting CSRD output renders the inputs and
// narrative directly.
const COMPANY_PROFILE_SEED: MetricConfig = {
  isMaterial: true,
  inputs: [
    // VSME §24(a) — the very first thing the standard asks the
    // undertaking to disclose: which of the two modules it has chosen.
    // Modelled as a boolean (`true` = Option B = Basic + Comprehensive,
    // `false` = Option A = Basic only) rather than a string enum so we
    // don't have to extend the input-type system for a single field.
    // The Reporting CSRD renders this back into the canonical
    // "Option A / Option B" wording so the report reads correctly.
    {
      name: "reports_comprehensive",
      type: "boolean",
      label: "Also reports the Comprehensive Module (Option B)",
    },
    // VSME §12 — the reporting year. Captured here so the Reporting
    // CSRD subtitle reads `for FY <year>` from a single source of
    // truth instead of a hardcoded literal, and so the "Roll over
    // to next year" action has a number to bump. Numeric input
    // (e.g. 2024), `nonNegative` because negative years are not a
    // thing; `required` because the report explicitly carries the
    // FY tag and a missing year would render `FY 0` which looks
    // broken to a reader.
    {
      name: "reporting_year",
      type: "number",
      label: "Reporting financial year",
      required: true,
      nonNegative: true,
    },
    // VSME §24 — the undertaking's legal name. Not itemised among the
    // §24(e) datapoints (legal form, NACE, financials, headcount,
    // country), but a sustainability statement is a document *about* a
    // named entity: the Reporting CSRD header reads this to attribute
    // the report instead of leaving it anonymous. Surfaced only in the
    // header — deliberately kept out of the `report = …` line so it
    // isn't also duplicated as a row inside the B1 disclosure block.
    // `required` so the guided editor flags a blank.
    { name: "legal_name", type: "string", label: "Legal name", required: true },
    { name: "legal_form", type: "string", label: "Legal form", required: true },
    {
      name: "nace_code",
      type: "string",
      label: "NACE sector code(s)",
      required: true,
    },
    {
      name: "balance_sheet_eur",
      type: "number",
      label: "Balance sheet total (€)",
      required: true,
      nonNegative: true,
    },
    {
      name: "revenue_eur",
      type: "number",
      label: "Annual turnover (€)",
      required: true,
      nonNegative: true,
    },
    {
      name: "total_employees",
      type: "number",
      label: "Employees (headcount or FTE)",
      required: true,
      nonNegative: true,
    },
    {
      name: "country",
      type: "string",
      label: "Country of primary operations",
      required: true,
    },
    {
      name: "report_consolidated",
      type: "boolean",
      label: "Report prepared on a consolidated basis (incl. subsidiaries)",
    },
    {
      name: "has_certifications",
      type: "boolean",
      label: "Holds sustainability certifications / labels",
    },
    {
      name: "has_omissions",
      type: "boolean",
      label: "Disclosures omitted as classified or sensitive",
    },
  ],
  // Input names match the canonical identifiers consumed by the scored
  // metrics (total_employees, revenue_eur, balance_sheet_eur, country) —
  // so the registry's `factSource` declaration on B1 picks them up
  // verbatim and the scored formulas see them as if they were local
  // inputs, without ever holding a duplicate value.
  formula: `report = reports_comprehensive, reporting_year, legal_form, nace_code, balance_sheet_eur, revenue_eur, total_employees, country, report_consolidated, has_certifications, has_omissions`,
  // Site list, subsidiaries and certifications used to live in this
  // narrative as free-form paragraphs; they're now structured under
  // `tables` below, which leaves the narrative free for the things
  // that genuinely don't fit a row (classified omissions, forward-
  // looking notes the undertaking wants to surface alongside the
  // identification data).
  narrative:
    "Classified or sensitive omissions: none.\n\nFuture certifications: ISO 14001 is planned within 24 months — once awarded it will be added to the Certifications & labels table above.",
  values: {
    reports_comprehensive: true,
    reporting_year: 2024,
    legal_name: "Rossi Manifatture S.r.l.",
    legal_form: "S.r.l.",
    nace_code: "C25 — Manufacture of fabricated metal products",
    balance_sheet_eur: 2200000,
    revenue_eur: 1500000,
    total_employees: 50,
    country: "Italy",
    report_consolidated: false,
    has_certifications: false,
    has_omissions: false,
  },
  weights: {},
  ranges: {},
  // Structured B1 tables (schemas declared in `lib/guided/tables.ts`).
  // Sites is pre-populated with the registered office for the SME
  // profile; subsidiaries and certifications start empty (the seed
  // company is not consolidated and holds no certifications today),
  // matching the boolean flags above.
  tables: {
    sites: [
      {
        label: "Registered office & production site",
        address: "Via Esempio 1",
        postal_code: "20100",
        city: "Milano",
        country: "Italy",
        coordinates: "45.46420, 9.19000",
      },
    ],
    subsidiaries: [],
    certifications: [],
  },
};

// VSME B2 — practices, policies and future initiatives for the
// transition to a more sustainable economy. Disclosure entry; the
// editor captures the four maturity flags (practices / policies /
// initiatives / targets) as booleans, plus public-availability of the
// policies. The descriptive content for each — which is genuinely
// multi-paragraph — lives in the narrative textarea rather than being
// crammed into single-line string inputs.
const SUSTAINABILITY_POLICIES_SEED: MetricConfig = {
  isMaterial: true,
  inputs: [
    {
      name: "has_practices",
      type: "boolean",
      label: "Specific sustainability practices in place",
    },
    {
      name: "has_policies",
      type: "boolean",
      label: "Sustainability policies in force",
    },
    {
      name: "policies_publicly_available",
      type: "boolean",
      label: "Policies are publicly available",
    },
    {
      name: "has_future_initiatives",
      type: "boolean",
      label: "Forward-looking initiatives planned",
    },
    {
      name: "has_targets",
      type: "boolean",
      label: "Targets in place to monitor implementation",
    },
  ],
  formula: `report = has_practices, has_policies, policies_publicly_available, has_future_initiatives, has_targets`,
  narrative:
    "Practices: LED relamping of the production hall (2024), separate waste collection across the shop floor, Guarantee-of-Origin electricity supply, supplier code of conduct under draft.\n\nPolicies: a consolidated sustainability policy is in preparation; current practices are documented in internal procedures only and not yet publicly available.\n\nFuture initiatives: adoption of a written sustainability policy, ISO 14001 certification, and a formal climate transition plan within 24 months.\n\nTargets (working): −30% Scope 1+2 emissions vs 2022 by 2030; 100% renewable electricity by 2026.\n\nAccountability: the Operations Director is the most senior figure accountable for implementation (C2 enrichment).",
  values: {
    has_practices: true,
    has_policies: false,
    policies_publicly_available: false,
    has_future_initiatives: true,
    has_targets: false,
  },
  weights: {},
  ranges: {},
};

// VSME C1 — business model and sustainability-related strategy
// elements. Disclosure entry: the four narrative dimensions (products,
// markets, relationships, sustainability links) live in the narrative
// textarea where paragraph breaks survive; only the single yes/no flag
// "strategy documented" surfaces as a structured input.
const BUSINESS_STRATEGY_SEED: MetricConfig = {
  isMaterial: true,
  inputs: [
    {
      name: "strategy_documented",
      type: "boolean",
      label: "Strategy documented in writing",
    },
  ],
  formula: `report = strategy_documented`,
  narrative:
    "Products & services: fabricated metal components for automotive and industrial-equipment OEMs (laser cutting, bending, light welding, surface finishing).\n\nMarkets: B2B sales, ~70% Italy and ~30% EU (DE, FR, ES). Primarily tier-2 suppliers to OEMs.\n\nKey relationships: top 10 customers account for ~80% of revenue; main suppliers are EU steel service centres and surface-finishing subcontractors.\n\nSustainability links to strategy: decarbonisation of the production process and supplier-due-diligence readiness are positioned as conditions for retaining large OEM customers (their own CSRD reporting cascades requirements down the chain).",
  values: {
    strategy_documented: false,
  },
  weights: {},
  ranges: {},
};

// Build the factory state at call time (not as a frozen module-level
// constant) so that callers — the slice's initialState, `resetMetric`, and
// `persist.ts`'s sanitize — each get a fresh independent copy that can be
// mutated by reducers without aliasing.
export function defaultMetricsState(): MetricsState {
  const byId: Record<string, MetricConfig> = {};
  // Per-metric seeds keyed by registry id. Anything not in this map
  // gets `EMPTY_CONFIG` — the placeholder pages render the editor
  // shell with no inputs/formula, ready for the user to fill in (or
  // for us to add a domain-specific seed in a future commit).
  const SEEDS: Record<string, MetricConfig> = {
    // VSME Basic — Environmental
    "environmental/energy-consumption": ENERGY_CONSUMPTION_SEED,
    "environmental/co2-emissions": CO2_EMISSIONS_SEED,
    "environmental/water-usage": WATER_USAGE_SEED,
    "environmental/waste-management": WASTE_MANAGEMENT_SEED,
    "environmental/pollution": POLLUTION_SEED,
    "environmental/biodiversity": BIODIVERSITY_SEED,
    // VSME Comprehensive — Environmental
    "environmental/ghg-targets": GHG_TARGETS_SEED,
    "environmental/climate-risks": CLIMATE_RISKS_SEED,
    // VSME Basic — Social
    "social/human-resources": HUMAN_RESOURCES_SEED,
    "social/health-and-safety": HEALTH_AND_SAFETY_SEED,
    "social/pay-and-training": PAY_AND_TRAINING_SEED,
    // VSME Comprehensive — Social
    "social/inclusivity": INCLUSIVITY_SEED,
    "social/human-rights-policies": HUMAN_RIGHTS_POLICIES_SEED,
    "social/human-rights-incidents": HUMAN_RIGHTS_INCIDENTS_SEED,
    // VSME Basic — Governance
    "governance/ethics-and-compliance": ETHICS_AND_COMPLIANCE_SEED,
    // VSME Comprehensive — Governance
    "governance/cda": CDA_SEED,
    "governance/controversial-sectors": CONTROVERSIAL_SECTORS_SEED,
    // VSME General-information disclosures (B1, B2, C1)
    "general/company-profile": COMPANY_PROFILE_SEED,
    "general/sustainability-policies": SUSTAINABILITY_POLICIES_SEED,
    "general/business-strategy": BUSINESS_STRATEGY_SEED,
  };
  for (const m of INFORMATION_METRICS) {
    const seed = SEEDS[m.id];
    byId[m.id] = structuredClone(seed ?? EMPTY_CONFIG);
  }
  return { byId };
}

const initialState: MetricsState = defaultMetricsState();

const slice = createSlice({
  name: "metrics",
  initialState,
  reducers: {
    addInput: (
      state,
      action: PayloadAction<{ metricId: string; input: InputDefinition }>,
    ) => {
      const { metricId, input } = action.payload;
      const m = state.byId[metricId];
      if (!m) return;
      // Reject duplicate names. The UI also validates before dispatching,
      // but the slice keeps the invariant so a buggy caller can't corrupt
      // the input list.
      if (m.inputs.some((i) => i.name === input.name)) return;
      m.inputs.push(input);
      // Keep values in lockstep with inputs — every defined input has a
      // value, even if it's the type-default zero. Saves the editor and
      // the formula evaluator from carrying "may not exist" branches.
      m.values[input.name] = defaultValueFor(input.type);
    },

    removeInput: (
      state,
      action: PayloadAction<{ metricId: string; name: string }>,
    ) => {
      const { metricId, name } = action.payload;
      const m = state.byId[metricId];
      if (!m) return;
      m.inputs = m.inputs.filter((i) => i.name !== name);
      delete m.values[name];
    },

    setInputValue: (
      state,
      action: PayloadAction<{ metricId: string; name: string; value: Value }>,
    ) => {
      const { metricId, name, value } = action.payload;
      const m = state.byId[metricId];
      if (!m) return;
      const def = m.inputs.find((i) => i.name === name);
      if (!def) return;
      if (!valueMatchesType(value, def.type)) return;
      // Numeric clamp for inputs flagged `nonNegative`. Clamps
      // rather than rejects so a user mid-edit (e.g. having just
      // typed "-" before the rest of the digits) sees the field
      // settle at 0 instead of silently dropping the keystroke.
      // The native `<input type="number">` already declines most
      // negative entries on its own, but a manual edit or a paste
      // can still slip a negative through — the slice is the
      // last line of defence.
      if (
        def.type === "number" &&
        def.nonNegative === true &&
        typeof value === "number" &&
        value < 0
      ) {
        m.values[name] = 0;
        return;
      }
      m.values[name] = value;
    },

    setFormula: (
      state,
      action: PayloadAction<{ metricId: string; formula: string }>,
    ) => {
      const { metricId, formula } = action.payload;
      const m = state.byId[metricId];
      if (!m) return;
      m.formula = formula;
    },

    setVarWeight: (
      state,
      action: PayloadAction<{
        metricId: string;
        name: string;
        weight: number;
      }>,
    ) => {
      const { metricId, name, weight } = action.payload;
      const m = state.byId[metricId];
      if (!m) return;
      // The slice clamps to a sane integer range. The UI's slider also
      // bounds the value, but a buggy or programmatic dispatch shouldn't
      // be able to put garbage into the persisted state.
      if (!Number.isFinite(weight)) return;
      m.weights[name] = Math.max(0, Math.min(255, Math.round(weight)));
    },

    setVarRange: (
      state,
      action: PayloadAction<{
        metricId: string;
        name: string;
        min: number;
        max: number;
      }>,
    ) => {
      const { metricId, name, min, max } = action.payload;
      const m = state.byId[metricId];
      if (!m) return;
      // Reject NaN / Infinity. Allow min === max (degenerate range —
      // the score computation treats it as a step function) and even
      // min > max (the user might be mid-edit; the score computation
      // is defensive). The UI is expected to coordinate the two fields
      // sensibly, but we don't enforce ordering at the slice boundary.
      if (!Number.isFinite(min) || !Number.isFinite(max)) return;
      m.ranges[name] = { min, max };
    },

    resetMetric: (state, action: PayloadAction<{ metricId: string }>) => {
      const { metricId } = action.payload;
      const factory = defaultMetricsState();
      if (factory.byId[metricId]) {
        state.byId[metricId] = factory.byId[metricId];
      }
    },

    setMaterial: (
      state,
      action: PayloadAction<{ metricId: string; isMaterial: boolean }>,
    ) => {
      const { metricId, isMaterial } = action.payload;
      const m = state.byId[metricId];
      if (!m) return;
      m.isMaterial = isMaterial;
      // Flipping back to material clears any stale not-material reason —
      // keeping it would let an old "Not material: …" string resurface
      // in the report if the user toggles a second time. The reason is
      // tied to the not-material *decision*, so it lives only as long
      // as the decision does.
      if (isMaterial) m.notMaterialReason = undefined;
    },

    setNotMaterialReason: (
      state,
      action: PayloadAction<{ metricId: string; reason: string }>,
    ) => {
      const { metricId, reason } = action.payload;
      const m = state.byId[metricId];
      if (!m) return;
      // Only stored when the metric is actually flagged not-material —
      // a stray dispatch on a material metric would otherwise plant a
      // dormant reason that resurfaces on the next toggle.
      if (!m.isMaterial) m.notMaterialReason = reason;
    },

    setNarrative: (
      state,
      action: PayloadAction<{ metricId: string; narrative: string }>,
    ) => {
      const { metricId, narrative } = action.payload;
      const m = state.byId[metricId];
      if (!m) return;
      m.narrative = narrative;
    },

    // Append a supporting document to the metric-level `documents`
    // list. The caller has already put the bytes in IndexedDB by the
    // time this fires; this reducer only records the FileRef.
    addDocument: (
      state,
      action: PayloadAction<{ metricId: string; document: FileRef }>,
    ) => {
      const { metricId, document } = action.payload;
      const m = state.byId[metricId];
      if (!m) return;
      if (!m.documents) m.documents = [];
      // Defensive: if the same id is added twice (shouldn't happen, the
      // UI generates fresh ids), keep a single entry. Match by id, not
      // by name, since the user may upload two files with the same
      // filename on purpose.
      if (m.documents.some((d) => d.id === document.id)) return;
      m.documents.push(document);
    },

    // Remove a supporting document from the metric-level list. The
    // caller is responsible for deleting the bytes from IndexedDB
    // before (or after) dispatching — this reducer only touches the
    // metadata.
    removeDocument: (
      state,
      action: PayloadAction<{ metricId: string; documentId: string }>,
    ) => {
      const { metricId, documentId } = action.payload;
      const m = state.byId[metricId];
      if (!m || !m.documents) return;
      m.documents = m.documents.filter((d) => d.id !== documentId);
    },

    // Append a new row to a structured table. The caller passes a
    // pre-built row matching the table's schema (the UI uses
    // `defaultTableRow(schema)` from `lib/guided/tables` to do this);
    // the slice intentionally stays schema-agnostic so it doesn't
    // need to import UI-layer code. Persistence reconciles each row
    // against the declared schema on load, so an out-of-band caller
    // that passes a malformed row gets corrected at the next reload.
    addTableRow: (
      state,
      action: PayloadAction<{
        metricId: string;
        table: string;
        row: Record<string, Value>;
      }>,
    ) => {
      const { metricId, table, row } = action.payload;
      const m = state.byId[metricId];
      if (!m) return;
      if (!m.tables) m.tables = {};
      if (!m.tables[table]) m.tables[table] = [];
      m.tables[table].push(row);
    },

    // Remove the row at `index` from a structured table. Out-of-range
    // indices are no-ops — defends against a stale UI dispatching
    // after a concurrent delete (e.g. two windows on the same data).
    removeTableRow: (
      state,
      action: PayloadAction<{
        metricId: string;
        table: string;
        index: number;
      }>,
    ) => {
      const { metricId, table, index } = action.payload;
      const m = state.byId[metricId];
      if (!m?.tables?.[table]) return;
      const rows = m.tables[table];
      if (index < 0 || index >= rows.length) return;
      rows.splice(index, 1);
    },

    // Update a single cell. Like `setInputValue` (its scalar
    // counterpart) it takes the column type implicitly through the
    // caller — the UI knows the schema and only emits values matching
    // the column type. A malformed value still lands in the row;
    // persistence's `reconcileTables` rejects type mismatches on the
    // next load, so the worst-case is a single bad cell in the
    // current session.
    setTableCell: (
      state,
      action: PayloadAction<{
        metricId: string;
        table: string;
        index: number;
        column: string;
        value: Value;
      }>,
    ) => {
      const { metricId, table, index, column, value } = action.payload;
      const m = state.byId[metricId];
      if (!m?.tables?.[table]) return;
      const row = m.tables[table][index];
      if (!row) return;
      row[column] = value;
    },
  },
});

export const {
  addInput,
  removeInput,
  setInputValue,
  setFormula,
  setVarWeight,
  setVarRange,
  resetMetric,
  setMaterial,
  setNotMaterialReason,
  setNarrative,
  addDocument,
  removeDocument,
  addTableRow,
  removeTableRow,
  setTableCell,
} = slice.actions;
export default slice.reducer;
