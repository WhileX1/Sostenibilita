// Lightweight localStorage persistence — no extra dependency, no PersistGate,
// no rehydration race. The flow is:
//   1. The store boots with the slices' default state on both server and
//      client (so SSR and the first client render produce identical HTML).
//   2. After mount, the client dispatches a `HYDRATE` action carrying any
//      saved state. The store's top-level reducer shallow-merges it in.
//   3. `store.subscribe` fires on every change and writes a debounced
//      snapshot back to localStorage.
//
// `counter` is the boilerplate demo slice and is intentionally NOT persisted.

import {
  DESKTOP_ITEMS,
  WINDOW_REGISTRY,
} from "@/lib/windows/registry";
import {
  INFORMATION_METRICS,
  MAX_WEIGHT,
  SCORED_METRICS,
} from "@/lib/scoring/config";
import {
  autoPosition,
  type IconPosition,
} from "../slices/desktopIconsSlice";
import {
  defaultMetricsState,
  defaultValueFor,
  type FileRef,
  type InputDefinition,
  type InputType,
  type MetricConfig,
} from "../slices/metricsSlice";
import { getTableSchemas, defaultTableRow, type TableSchema } from "@/lib/guided/tables";
import type { Value } from "@/lib/formula";

const STORAGE_KEY = "sostenibilita:state";

// Bumped whenever the persisted shape changes incompatibly. A version we
// know how to migrate is upgraded in `loadPersisted`; an unknown version
// is dropped and replaced by defaults — better than half-applying state
// from an unfamiliar schema and confusing the UI.
//
// v3: extended the VSME coverage. Four ESRS-only metrics
// (value-chain-workers, affected-communities, consumers-end-users,
// supply-chain) were retired and nine VSME-aligned entries added
// (B1/B2/C1 disclosures plus B10/C3/C4/C6/C7/C8 scored). The id-keyed
// sanitizer below tolerates the change without needing remap code: old
// ids are silently dropped (they're absent from INFORMATION_METRICS),
// new ids fall back to their factory seed.
//
// v4: Company Profile inputs renamed to canonical fact names so the
// shared-facts machinery can read them by their consumer-side name
// (`employees_headcount` → `total_employees`, `turnover_eur` →
// `revenue_eur`, `country_primary` → `country`). The other scored
// metrics that used to carry local copies of these were stripped at
// the same time. Migration handled in `migrateCompanyProfileInputs`
// below — v3 blobs get the values silently relabelled so a user who
// had customised B1 keeps their numbers.
//
// v5: introduced `MetricConfig.documents` — a metric-level list of
// supporting documents that the GuidedDisclosure UI uses instead of
// the per-input attachment chip. Migration in
// `migrateDisclosureAttachments` walks each disclosure entry's
// inputs, lifts any `attachment` into the new `documents` list, and
// clears the per-input reference so the same FileRef doesn't get
// counted twice by the report's annex.
//
// v6: retired `InputDefinition.attachment` everywhere — scored
// metrics now also use the metric-level `documents` list, rendered
// by the unified `DocumentDropZone` widget. The migration that
// previously ran only on disclosure entries now runs on every
// metric, so a scored-metric user who'd uploaded evidence per input
// finds the same files in the new drop zone after the upgrade.
//
// v7: introduced `MetricConfig.tables` — list-shaped disclosure data
// (B1 sites with geolocation, subsidiaries when consolidated,
// certifications & labels) that previously lived as free-form
// paragraphs in the narrative. Reconciliation walks each schema
// declared in `lib/guided/tables.ts` for the metric, validates the
// persisted rows against it (drops unknown columns, fills missing
// ones with type defaults, rejects type-mismatched values), and
// substitutes the seed when no rows are present. Older blobs (v6
// and below) get the seed tables transparently — `tables` is
// undefined on load and `reconcileTables` falls back to the factory
// seed for any schema the metric declares.
//
// v8: Energy Consumption metric reshaped from a single
// `kwh_total + kwh_renewable` pair to the four-cell VSME §29 grid
// (electricity × fuels × renewable × non-renewable). Migration in
// `migrateEnergyConsumptionInputs` rewrites inputs and formula on
// older blobs and distributes the persisted totals into the
// electricity row — fuels default to 0 because the legacy shape
// didn't separate them. The VSME §29 disclosure table then renders
// real numbers instead of zeros for users who upgrade in place.
//
// v9: Company Profile gained a `legal_name` input so the Reporting
// CSRD header can name the undertaking — before v9 the statement was
// anonymous, identified only by legal form, NACE and country.
// Migration in `migrateCompanyProfileLegalName` prepends the input
// with an empty value (the user fills in their own name; the factory
// seed's demo name must not leak into a real assessment).
const SCHEMA_VERSION = 9;

// Map of old → new input names for the Company Profile metric. Used
// to relabel the persisted `inputs`/`values` for v3 blobs as they
// load into v4. The keys mirror the seed shape at v3; the values
// match the canonical fact names declared on B1's `factSource`.
const COMPANY_PROFILE_INPUT_RENAMES: Record<string, string> = {
  employees_headcount: "total_employees",
  turnover_eur: "revenue_eur",
  country_primary: "country",
};

// Subset of RootState we care about. Defined structurally to avoid
// importing RootState here (which would create a load-order cycle with
// store.ts).
export interface PersistedState {
  windows: {
    order: string[];
    activeId: string | null;
    maximized: Record<string, true>;
  };
  desktopIcons: {
    byId: Record<string, IconPosition>;
  };
  esg: {
    weights: Record<string, number>;
  };
  metrics: {
    byId: Record<string, MetricConfig>;
  };
}

interface Envelope {
  v: number;
  state: PersistedState;
  // Optional attachment bytes, keyed by `FileRef.id`, encoded as
  // full data URLs (`data:<mime>;base64,<payload>`). Present only
  // in JSON files produced by `serializeExportedState`; the
  // localStorage path never sets this field (the bytes already
  // live in IndexedDB on the same machine and would be wasteful
  // duplication). The shape is non-breaking — older importers
  // that don't know about it simply ignore the field, and a
  // newer importer that finds it absent gets an empty map.
  attachments?: Record<string, string>;
}

const DEFAULT_WEIGHT = Math.round(MAX_WEIGHT / 2);

function isIconPosition(p: unknown): p is IconPosition {
  if (typeof p !== "object" || p === null) return false;
  const q = p as Partial<IconPosition>;
  return (
    (q.side === "left" || q.side === "right") &&
    typeof q.col === "number" &&
    typeof q.row === "number" &&
    Number.isFinite(q.col) &&
    Number.isFinite(q.row) &&
    q.col >= 0 &&
    q.row >= 0
  );
}

function isInputType(t: unknown): t is InputType {
  return t === "number" || t === "boolean" || t === "string";
}

function isInputDefinition(p: unknown): p is InputDefinition {
  if (typeof p !== "object" || p === null) return false;
  const q = p as Partial<InputDefinition>;
  if (typeof q.name !== "string" || q.name.length === 0) return false;
  if (!isInputType(q.type)) return false;
  if (q.label !== undefined && typeof q.label !== "string") return false;
  // `required` and `nonNegative` were added without a schema bump
  // (purely additive optional fields). Tolerate their absence —
  // a v6 blob with the older shape still validates here, and the
  // current seed sets the flags so a `Reset to defaults` brings
  // them back. Reject non-boolean values to keep the runtime
  // contract intact.
  if (q.required !== undefined && typeof q.required !== "boolean") return false;
  if (q.nonNegative !== undefined && typeof q.nonNegative !== "boolean") {
    return false;
  }
  // Legacy `attachment` field (retired in v6) may still ride along
  // on an older blob — the migration in `migrateInputAttachments`
  // sweeps it into `documents[]` before reconcile, so here we just
  // tolerate its presence and ignore the value.
  return true;
}

function isFileRef(p: unknown): p is FileRef {
  if (typeof p !== "object" || p === null) return false;
  const q = p as Partial<FileRef>;
  return (
    typeof q.id === "string" &&
    q.id.length > 0 &&
    typeof q.name === "string" &&
    typeof q.type === "string" &&
    typeof q.size === "number" &&
    Number.isFinite(q.size)
  );
}

function isMetricConfig(p: unknown): p is MetricConfig {
  if (typeof p !== "object" || p === null) return false;
  const q = p as Partial<MetricConfig>;
  if (typeof q.formula !== "string") return false;
  if (!Array.isArray(q.inputs)) return false;
  if (!q.inputs.every(isInputDefinition)) return false;
  // `values` must be an object — individual entries are reconciled in
  // `reconcileMetric` below (missing entries get defaults, type
  // mismatches reset). Don't reject the whole metric just because one
  // value drifted — that would lose the user's whole formula.
  if (typeof q.values !== "object" || q.values === null) return false;
  return true;
}

function valueMatchesType(v: unknown, type: InputType): v is Value {
  if (type === "number") return typeof v === "number" && Number.isFinite(v);
  if (type === "boolean") return typeof v === "boolean";
  return typeof v === "string";
}

// Drop value entries for inputs that no longer exist, fill in missing
// values with the per-type default, and reset values whose type no
// longer matches their input definition. The result has the invariant
// `Object.keys(values) === inputs.map(i => i.name)` that the slice
// reducers maintain at runtime.
function reconcileValues(persisted: MetricConfig): Record<string, Value> {
  const out: Record<string, Value> = {};
  for (const inp of persisted.inputs) {
    const v = persisted.values[inp.name];
    out[inp.name] = valueMatchesType(v, inp.type) ? v : defaultValueFor(inp.type);
  }
  return out;
}

// Per-variable slider weights. The map's keys are identifier names
// (strings — any valid DSL identifier) and values are integer raw
// weights; we keep stale keys (variables that no longer appear in the
// formula's `score = …`) so a temporary edit doesn't wipe out a user's
// chosen weight. Anything that isn't a finite number is dropped — the
// UI then falls back to the default weight.
function reconcileWeights(persisted: unknown): Record<string, number> {
  if (typeof persisted !== "object" || persisted === null) return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(persisted as Record<string, unknown>)) {
    if (typeof v !== "number" || !Number.isFinite(v)) continue;
    out[k] = Math.max(0, Math.min(255, Math.round(v)));
  }
  return out;
}

// Metric-level supporting documents — list of FileRefs. Each entry
// is validated structurally; malformed ones are dropped without
// taking down the rest of the list (a corrupted blob shouldn't
// erase every other attachment the user uploaded). The bytes
// remain in IndexedDB; a follow-up `gcAttachments` pass sweeps
// them only if the FileRef truly went missing here.
function reconcileDocuments(persisted: unknown): FileRef[] {
  if (!Array.isArray(persisted)) return [];
  return persisted.filter(isFileRef);
}

// Validate one persisted row against a schema. Drops keys the
// schema no longer declares, fills missing columns with the
// type-default, resets type-mismatched values to the type-default.
// The returned row has *exactly* the columns the current schema
// declares — the same shape `defaultTableRow` would produce, which
// keeps the editor and the report from having to defend against
// stale-column noise.
function reconcileTableRow(
  schema: TableSchema,
  persisted: unknown,
): Record<string, Value> {
  const blank = defaultTableRow(schema);
  if (typeof persisted !== "object" || persisted === null) return blank;
  const src = persisted as Record<string, unknown>;
  const out: Record<string, Value> = {};
  for (const col of schema.columns) {
    const v = src[col.name];
    out[col.name] = valueMatchesType(v, col.type) ? v : blank[col.name];
  }
  return out;
}

// Reconcile the entire `tables` map for one metric against the
// schemas declared in `lib/guided/tables.ts`. A schema with no
// persisted rows falls back to the factory seed (so an old blob
// that pre-dates the tables feature inherits the seeded sites
// table, instead of opening on an empty editor); a schema with
// some persisted rows keeps those rows but validates each one.
// Schemas no longer declared (a future cleanup) silently drop —
// the editor and the report only iterate the current schema list,
// so orphan keys would be invisible noise anyway.
//
// Pass `factoryTables` so the fallback path doesn't have to re-
// import the seed; the caller already holds the factory state.
function reconcileTables(
  metricId: string,
  persisted: unknown,
  factoryTables: Record<string, Record<string, Value>[]> | undefined,
): Record<string, Record<string, Value>[]> | undefined {
  const schemas = getTableSchemas(metricId);
  if (schemas.length === 0) return undefined;
  const src =
    typeof persisted === "object" && persisted !== null
      ? (persisted as Record<string, unknown>)
      : {};
  const out: Record<string, Record<string, Value>[]> = {};
  for (const schema of schemas) {
    const raw = src[schema.name];
    if (Array.isArray(raw)) {
      out[schema.name] = raw.map((r) => reconcileTableRow(schema, r));
    } else {
      // Persisted blob predates the schema — seed the table from
      // the factory state. This is the v6 → v7 upgrade path: a
      // user whose B1 had no `tables` field inherits the seeded
      // registered-office row instead of an empty list.
      out[schema.name] = factoryTables?.[schema.name]
        ? factoryTables[schema.name].map((r) => reconcileTableRow(schema, r))
        : [];
    }
  }
  return out;
}

// Per-variable [min, max] judgement ranges. Same rule as weights: stale
// keys are kept (a temporary formula edit shouldn't wipe range choices),
// malformed entries are dropped silently. Range objects must have both
// `min` and `max` as finite numbers; missing/typo'd halves drop the entry.
function reconcileRanges(
  persisted: unknown,
): Record<string, { min: number; max: number }> {
  if (typeof persisted !== "object" || persisted === null) return {};
  const out: Record<string, { min: number; max: number }> = {};
  for (const [k, v] of Object.entries(persisted as Record<string, unknown>)) {
    if (typeof v !== "object" || v === null) continue;
    const r = v as { min?: unknown; max?: unknown };
    if (typeof r.min !== "number" || !Number.isFinite(r.min)) continue;
    if (typeof r.max !== "number" || !Number.isFinite(r.max)) continue;
    out[k] = { min: r.min, max: r.max };
  }
  return out;
}

// Reconcile a persisted blob with the current registry. Two failure modes
// matter: (a) ids that have since been removed must be dropped (otherwise
// the taskbar/icon grid would render entries with no Component), and
// (b) ids added since the last session must be filled in with defaults
// (otherwise the icon grid would render with holes).
function sanitize(state: PersistedState): PersistedState {
  const knownWindowIds = new Set(Object.keys(WINDOW_REGISTRY));

  const order = state.windows.order.filter((id) => knownWindowIds.has(id));
  const activeId =
    state.windows.activeId && order.includes(state.windows.activeId)
      ? state.windows.activeId
      : null;
  const maximized: Record<string, true> = {};
  for (const id of Object.keys(state.windows.maximized)) {
    if (order.includes(id)) maximized[id] = true;
  }

  // Every desktop-visible id must have a position — pick the persisted
  // one if valid, otherwise fall back to autoPosition. Older blobs (from
  // before the per-area folder rework) carry positions for the 15 metric
  // ids that no longer render on the desktop; we silently drop them by
  // restricting iteration to `DESKTOP_ITEMS`. Adding a new desktop entry
  // (a future folder, an extra Objective output) automatically gets a
  // default cell here without breaking previously-saved sessions.
  const iconsById: Record<string, IconPosition> = {};
  DESKTOP_ITEMS.forEach((def, i) => {
    const persisted = state.desktopIcons.byId?.[def.id];
    iconsById[def.id] = isIconPosition(persisted)
      ? persisted
      : autoPosition(i, DESKTOP_ITEMS.length);
  });

  // Same shape recovery for weights: every scored metric gets an entry,
  // either a clamped persisted value or the midpoint default.
  const weights: Record<string, number> = {};
  for (const m of SCORED_METRICS) {
    const v = state.esg?.weights?.[m.id];
    weights[m.id] =
      typeof v === "number" && Number.isFinite(v)
        ? Math.max(0, Math.min(MAX_WEIGHT, Math.round(v)))
        : DEFAULT_WEIGHT;
  }

  // Same recovery for metric configs: every scored OR disclosure id gets
  // an entry — the metric editor and the report iterate the union via
  // `INFORMATION_METRICS`, so the persisted shape has to match. A
  // persisted entry that no longer matches the runtime shape falls back
  // to the factory seed for that metric. A valid persisted entry still
  // has its `values` reconciled — orphan keys dropped, missing keys
  // filled, type-mismatched values reset — so the slice's runtime
  // invariant (values keys === input names) holds even after migration.
  const factoryMetrics = defaultMetricsState();
  const metricsById: Record<string, MetricConfig> = {};
  for (const m of INFORMATION_METRICS) {
    let persisted = state.metrics?.byId?.[m.id];
    // v3 → v4 in-place rename for Company Profile inputs, then
    // v4 → v5 attachment lift for any disclosure entry. Both run
    // before reconcile so the downstream helpers see the already-
    // migrated shape.
    if (isMetricConfig(persisted)) {
      persisted = {
        ...persisted,
        inputs: persisted.inputs.map((i) => ({ ...i })),
        values: { ...persisted.values },
        documents: persisted.documents ? [...persisted.documents] : undefined,
      };
      if (m.id === "general/company-profile") {
        migrateCompanyProfileInputs(persisted);
        migrateCompanyProfileLegalName(persisted);
      }
      // v7 → v8: Energy Consumption gained the four-cell VSME §29
      // grid. Shape-detection inside the migration short-circuits
      // when the new fields are already in place, so this is a
      // safe no-op on freshly-seeded configs.
      if (m.id === "environmental/energy-consumption") {
        migrateEnergyConsumptionInputs(persisted);
      }
      // v6: every metric (scored AND disclosure) lifts legacy
      // per-input attachments into the unified `documents` list.
      // Previous versions ran this only for disclosures; widening
      // the sweep here is what carries the v5 → v6 upgrade.
      migrateInputAttachments(persisted);
    }
    if (isMetricConfig(persisted)) {
      // `isMaterial` was added after the v2 shape — older blobs lack
      // the field. Default to `true` so existing assessments keep
      // contributing to the rating; the user can flip the switch
      // explicitly if they want a topic re-categorised. The reason is
      // only kept when the metric is actually flagged not material.
      //
      // General-information disclosures (B1 Company Profile, B2
      // Sustainability Policies, C1 Business Strategy) are always
      // material by definition — they're identification / governance
      // disclosures, not topical assessments, so "not material to
      // this organisation" is a semantic mismatch (an undertaking
      // can't opt out of describing its own legal form or business
      // model). The editor for these no longer surfaces the toggle;
      // the persisted blob is normalized here so an older session
      // that flipped one of them off transparently comes back true.
      const forceMaterial = m.disclosure === true;
      const isMaterial =
        forceMaterial ||
        (typeof (persisted as Partial<MetricConfig>).isMaterial === "boolean"
          ? (persisted as MetricConfig).isMaterial
          : true);
      const reasonRaw = (persisted as Partial<MetricConfig>)
        .notMaterialReason;
      const notMaterialReason =
        !isMaterial && typeof reasonRaw === "string" ? reasonRaw : undefined;
      // `narrative` was added after the v2 shape — older blobs lack it.
      // It's optional (the report only renders the block when non-empty),
      // so a missing field just stays undefined; no schema bump needed.
      const narrativeRaw = (persisted as Partial<MetricConfig>).narrative;
      const narrative =
        typeof narrativeRaw === "string" ? narrativeRaw : undefined;
      const documents = reconcileDocuments(
        (persisted as Partial<MetricConfig>).documents,
      );
      // v7: structured tables. `reconcileTables` returns the merged
      // shape (every declared schema gets an entry, with the seed as
      // the v6→v7 fallback) or `undefined` for metrics without any
      // schema — the latter pass-through keeps the field absent on
      // the metrics that don't use it, so the persisted blob doesn't
      // grow no-op `tables: {}` rows.
      const tables = reconcileTables(
        m.id,
        (persisted as Partial<MetricConfig>).tables,
        factoryMetrics.byId[m.id]?.tables,
      );
      metricsById[m.id] = {
        isMaterial,
        notMaterialReason,
        // `inputs` already migrated above (legacy `attachment` field
        // lifted into the metric's `documents` list). Pass through
        // unchanged — the rest of the reconcile loop owns values,
        // weights, ranges separately.
        inputs: persisted.inputs,
        formula: persisted.formula,
        narrative,
        values: reconcileValues(persisted),
        // `weights` and `ranges` were added after the v2 schema bump;
        // older blobs simply lack the keys. The reconcile helpers
        // tolerate missing / malformed input by returning {}, so the
        // user's other metric data isn't lost when they upgrade in
        // place.
        weights: reconcileWeights(
          (persisted as Partial<MetricConfig>).weights,
        ),
        ranges: reconcileRanges(
          (persisted as Partial<MetricConfig>).ranges,
        ),
        // `documents` is the v5 addition. Persisted only when non-
        // empty, both to keep the localStorage blob compact and so a
        // metric without uploads doesn't ship a no-op `[]` through
        // every round-trip.
        ...(documents.length > 0 ? { documents } : null),
        // `tables` is the v7 addition. Present only on metrics that
        // declare a schema in `lib/guided/tables.ts` — today that's
        // just B1. Same compact-blob discipline as `documents`.
        ...(tables ? { tables } : null),
      };
    } else {
      metricsById[m.id] = factoryMetrics.byId[m.id];
    }
  }

  return {
    windows: { order, activeId, maximized },
    desktopIcons: { byId: iconsById },
    esg: { weights },
    metrics: { byId: metricsById },
  };
}

// Read persisted state from localStorage. Returns null on SSR, on an
// empty / corrupted blob, or on an unrecognised schema version — every
// failure path is silent so a broken localStorage entry can't take the
// app down.
//
// Migrations between known schema versions are handled by passing the
// older blob through `sanitize`: the sanitizer reads each field with
// optional chains and falls back to factory defaults when something is
// missing or malformed, so v1 blobs (no `metrics`) load cleanly into a v2
// shape without losing the user's window state, icon positions, or
// weights.
const KNOWN_SCHEMA_VERSIONS: ReadonlySet<number> = new Set([
  1,
  2,
  3,
  4,
  5,
  6,
  7,
  8,
  SCHEMA_VERSION,
]);

// Apply the v3 → v4 Company Profile rename to a metric config in
// place: walks the inputs list and the values map, swaps old keys for
// new ones, and preserves the user's data. Idempotent — running it
// on an already-migrated blob is a no-op because the old keys are
// absent.
function migrateCompanyProfileInputs(c: MetricConfig): void {
  c.inputs = c.inputs.map((inp) => {
    const renamed = COMPANY_PROFILE_INPUT_RENAMES[inp.name];
    return renamed ? { ...inp, name: renamed } : inp;
  });
  for (const [oldName, newName] of Object.entries(
    COMPANY_PROFILE_INPUT_RENAMES,
  )) {
    if (oldName in c.values) {
      c.values[newName] = c.values[oldName];
      delete c.values[oldName];
    }
  }
}

// v8 → v9: add the `legal_name` input to a Company Profile config that
// pre-dates it. Prepends the input definition and an empty value — the
// user types their own name (the factory seed's demo name must never
// be injected into a real assessment). Idempotent and shape-based: a
// no-op once `legal_name` is present, so it's harmless on an already-v9
// config. Runs before `reconcileValues`, which keeps the empty string
// verbatim and so preserves the slice's values-keys-match-input-names
// invariant.
function migrateCompanyProfileLegalName(c: MetricConfig): void {
  if (c.inputs.some((inp) => inp.name === "legal_name")) return;
  c.inputs = [
    { name: "legal_name", type: "string", label: "Legal name", required: true },
    ...c.inputs,
  ];
  c.values = { legal_name: "", ...c.values };
}

// v7 → v8: reshape Energy Consumption from the legacy
// `kwh_total + kwh_renewable` input pair to the four-cell VSME §29
// grid. The legacy shape carried only the electricity-equivalent
// total; the migration distributes that total into the renewable /
// non-renewable electricity cells (renewable = kwh_renewable,
// non-renewable = kwh_total − kwh_renewable) and leaves both fuel
// cells at 0. That isn't physically right for an undertaking that
// burnt gas on site — the user has to enter the breakdown manually
// — but it at least makes the §29 disclosure render real numbers
// instead of zeros, and preserves the metric's score (which reads
// `kwh_total`, `renewable_total`, and `iso_50001`, all unchanged
// across the two shapes).
//
// Detection is shape-based, not version-based: if either legacy
// input (`kwh_total`, `kwh_renewable`) is present on the metric and
// none of the new four cells are, we migrate. That way a v7 blob
// that pre-dates the rename (silent, no version bump on the seed
// change) is caught even though its envelope still reads v7.
// Idempotent — re-running on an already-migrated config is a no-op
// because the legacy inputs are gone and the new ones present.
function migrateEnergyConsumptionInputs(c: MetricConfig): void {
  const names = new Set(c.inputs.map((i) => i.name));
  const hasLegacy = names.has("kwh_total") || names.has("kwh_renewable");
  const hasNew =
    names.has("electricity_renewable_kwh") ||
    names.has("electricity_non_renewable_kwh") ||
    names.has("fuels_renewable_kwh") ||
    names.has("fuels_non_renewable_kwh");
  if (!hasLegacy || hasNew) return;
  const kwhTotal =
    typeof c.values.kwh_total === "number" ? c.values.kwh_total : 0;
  const kwhRenewable =
    typeof c.values.kwh_renewable === "number" ? c.values.kwh_renewable : 0;
  const electricityNonRenewable = Math.max(0, kwhTotal - kwhRenewable);
  // Rebuild inputs in seed order so the editor lays them out the
  // same way a fresh assessment does. Inputs that aren't part of
  // the §29 rename (`kwh_previous`, `iso_50001`) are preserved with
  // their persisted definitions to keep any user-edited label /
  // flags intact.
  const preserved = c.inputs.filter(
    (i) => i.name !== "kwh_total" && i.name !== "kwh_renewable",
  );
  c.inputs = [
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
    ...preserved,
  ];
  c.values = {
    ...c.values,
    electricity_renewable_kwh: kwhRenewable,
    electricity_non_renewable_kwh: electricityNonRenewable,
    fuels_renewable_kwh: 0,
    fuels_non_renewable_kwh: 0,
  };
  delete c.values.kwh_total;
  delete c.values.kwh_renewable;
  // Rewrite the formula to the new shape too — the persisted
  // formula still says `renewable_share = kwh_renewable / kwh_total`,
  // which would compile against the new inputs (those names are
  // computed intermediates now) but would lose the §29 disclosure
  // figures the report renders from `report = …`. Seed text kept
  // in sync with `ENERGY_CONSUMPTION_SEED.formula`.
  c.formula = `electricity_total = electricity_renewable_kwh + electricity_non_renewable_kwh
fuels_total = fuels_renewable_kwh + fuels_non_renewable_kwh
kwh_total = electricity_total + fuels_total
renewable_total = electricity_renewable_kwh + fuels_renewable_kwh
renewable_share = renewable_total / kwh_total
reduction = (kwh_previous - kwh_total) / kwh_previous
energy_intensity = kwh_total / revenue_eur

score = renewable_share + reduction + iso_50001 - energy_intensity
report = electricity_renewable_kwh, electricity_non_renewable_kwh, fuels_renewable_kwh, fuels_non_renewable_kwh, electricity_total, fuels_total, kwh_total, renewable_share, energy_intensity, iso_50001`;
}

// v5 → v6: lift per-input attachments off every metric and into the
// metric-level `documents` list. The DocumentDropZone widget
// replaces the per-input paperclip everywhere (scored E/S/G AND
// disclosure B1/B2/C1), so any FileRef left on `InputDefinition`
// would become unreachable. Keys-by-id so the bytes are preserved
// without re-uploading.
//
// Idempotent: re-running on a config whose inputs no longer carry
// attachments is a no-op. The legacy `attachment` field is read
// defensively through a `Partial<InputDefinition>` because the
// type is gone from the current schema; the runtime value still
// arrives from older blobs and the migration's whole purpose is to
// catch exactly that.
function migrateInputAttachments(c: MetricConfig): void {
  if (!c.documents) c.documents = [];
  for (const inp of c.inputs) {
    const legacy = inp as Partial<InputDefinition> & { attachment?: FileRef };
    if (!legacy.attachment) continue;
    const ref = legacy.attachment;
    delete legacy.attachment;
    if (c.documents.some((d) => d.id === ref.id)) continue;
    c.documents.push(ref);
  }
}

// Build an export-ready JSON string from the current persisted
// state plus the attachment bytes. Same envelope shape as the
// localStorage blob (`{ v, state }`) with an optional `attachments`
// map (data-URL keyed by FileRef id) when the caller wants the
// evidence files to ride along with the JSON. A consultant
// importing the file on another machine then has every PDF /
// image the user uploaded, without a separate transfer step.
//
// Pretty-printed (2-space indent) so a human opening the JSON in
// a text editor sees a structured document. The size cost of
// embedding attachments is significant — a 1 MB PDF becomes
// ~1.4 MB of base64 plus pretty-print whitespace — but the
// alternative (a ZIP wrapper) needs a new dependency the project
// doesn't carry today. Pass an empty `attachments` map (or omit
// the call to `serializeAttachments`) to keep the export
// configuration-only.
export function serializeExportedState(
  state: PersistedState,
  attachments?: Record<string, string>,
): string {
  const envelope: Envelope = { v: SCHEMA_VERSION, state };
  if (attachments && Object.keys(attachments).length > 0) {
    envelope.attachments = attachments;
  }
  return JSON.stringify(envelope, null, 2);
}

// Parse a JSON string in the export envelope format and return the
// sanitized state ready for `hydrate`. Mirrors `loadPersisted` but
// for strings instead of localStorage — used by the import-JSON
// flow in the Reporting CSRD window. Returns a tagged union so the
// caller can surface a precise error message rather than a generic
// "failed to import" — common failure modes (bad JSON, unknown
// version, missing fields) each get their own line.
export type ImportResult =
  | {
      ok: true;
      state: PersistedState;
      // Attachment bytes carried by this export, if any. Caller
      // applies them via `applyAttachments` *before* dispatching
      // `hydrate` so the documents listed in the imported state
      // resolve to real blobs the first time the user clicks them.
      attachments: Record<string, string>;
    }
  | { ok: false; error: string };

export function parseExportedState(text: string): ImportResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: "The file is not valid JSON." };
  }
  if (typeof parsed !== "object" || parsed === null) {
    return { ok: false, error: "The file does not contain a JSON object." };
  }
  const env = parsed as Partial<Envelope>;
  if (typeof env.v !== "number") {
    return {
      ok: false,
      error: "The file is missing a schema version (`v` field).",
    };
  }
  if (!KNOWN_SCHEMA_VERSIONS.has(env.v)) {
    return {
      ok: false,
      error: `Unknown schema version: v${env.v}. Expected v1–v${SCHEMA_VERSION}.`,
    };
  }
  if (typeof env.state !== "object" || env.state === null) {
    return {
      ok: false,
      error: "The file is missing the `state` payload.",
    };
  }
  // Structural check on the attachments map: optional, must be an
  // object of string values when present. A malformed entry is
  // silently dropped so a single bad data URL doesn't abort the
  // whole import.
  const attachments: Record<string, string> = {};
  if (env.attachments && typeof env.attachments === "object") {
    for (const [id, v] of Object.entries(env.attachments)) {
      if (typeof v === "string") attachments[id] = v;
    }
  }
  // Sanitize runs the same migrations and structural checks that
  // localStorage loading does, so an old-schema export upgrades on
  // import the same way a stale localStorage blob does.
  return {
    ok: true,
    state: sanitize(env.state as PersistedState),
    attachments,
  };
}

export function loadPersisted(): PersistedState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Envelope | null;
    if (!parsed || !parsed.state) return null;
    if (!KNOWN_SCHEMA_VERSIONS.has(parsed.v)) return null;
    return sanitize(parsed.state);
  } catch {
    return null;
  }
}

// Write the four persisted slices to localStorage. Errors (quota, private
// mode, disabled storage) are swallowed — persistence is best-effort and
// must not break the running app.
export function savePersisted(state: {
  windows: PersistedState["windows"];
  desktopIcons: PersistedState["desktopIcons"];
  esg: PersistedState["esg"];
  metrics: PersistedState["metrics"];
}): void {
  if (typeof window === "undefined") return;
  try {
    const envelope: Envelope = {
      v: SCHEMA_VERSION,
      state: {
        windows: state.windows,
        desktopIcons: state.desktopIcons,
        esg: state.esg,
        metrics: state.metrics,
      },
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(envelope));
  } catch {
    /* best-effort */
  }
}

export const HYDRATE = "persist/hydrate" as const;

export interface HydrateAction {
  type: typeof HYDRATE;
  payload: PersistedState;
}

export function hydrate(payload: PersistedState): HydrateAction {
  return { type: HYDRATE, payload };
}
