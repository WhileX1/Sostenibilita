import { WINDOW_DEFINITIONS, type WindowDefinition } from "@/lib/windows/registry";
import type { MetricConfig } from "@/store/slices/metricsSlice";
import type { Value } from "@/lib/formula";

// Single shared maximum for every metric's materiality weight. Sector-agnostic:
// the system doesn't pre-bake which metric matters more — the user expresses
// that in `Strategy` by lowering the sliders that don't apply to them.
export const MAX_WEIGHT = 10;

// The ESG metrics that contribute to the overall score — every registry
// entry flagged with `scored: true`. The Objective windows (Reporting
// CSRD, Rating ESG, Strategy) and General disclosure windows (Company
// Profile, Sustainability Policies, Business Strategy) are excluded:
// the former are outputs / configuration, the latter capture VSME
// general-information disclosures that don't produce a 0–100 rating.
export const SCORED_METRICS: WindowDefinition[] = WINDOW_DEFINITIONS.filter(
  (w) => w.scored === true,
);

// VSME B1/B2/C1 general-information windows — captured and persisted via
// the metric editor and printed in the report, but excluded from the
// materiality-weighted rating. The Reporting CSRD output renders them
// in a dedicated General-information section before the per-area scored
// blocks; Rating ESG and Strategy ignore them entirely.
export const DISCLOSURE_METRICS: WindowDefinition[] = WINDOW_DEFINITIONS.filter(
  (w) => w.disclosure === true,
);

// Every window that needs a `MetricConfig` record in the metrics slice —
// the union of scored metrics and disclosure entries. The slice's default
// seeder, the localStorage reconciler, and the report's iteration order
// all use this list so adding a new scored or disclosure entry is a
// single registry change without touching the storage plumbing.
export const INFORMATION_METRICS: WindowDefinition[] = [
  ...SCORED_METRICS,
  ...DISCLOSURE_METRICS,
];

// Registry entries that publish *facts* — values consumed transparently
// by other metrics' formulas. The Company Profile is the canonical
// fact source today (employees, turnover, balance sheet, country); the
// list grows as new shared business facts are identified.
export const FACT_SOURCES: WindowDefinition[] = WINDOW_DEFINITIONS.filter(
  (w) => w.factSource !== undefined && w.factSource.length > 0,
);

// Resolve the current value of every published fact, given the metrics
// slice state. Walks each fact-source metric, reads each fact name's
// value from its local inputs, and returns the flat name → value map
// the formula evaluator merges into scope. Facts whose source value
// is missing (the input was dropped, the metric was reset before the
// user re-entered it) are simply omitted — the formula then either
// references a fact that isn't there (runtime error the user sees in
// the editor) or falls back to a local input of the same name.
//
// Reading order matters when two source metrics publish the same fact
// name: later entries in `FACT_SOURCES` win, matching the order they
// appear in `WINDOW_REGISTRY`. We don't expect collisions in practice
// — facts are deliberately defined once — but the deterministic
// override behaviour is here in writing.
export function getFacts(
  metricsById: Record<string, MetricConfig>,
): Record<string, Value> {
  const facts: Record<string, Value> = {};
  for (const def of FACT_SOURCES) {
    const config = metricsById[def.id];
    if (!config) continue;
    for (const name of def.factSource ?? []) {
      const v = config.values[name];
      if (v !== undefined) facts[name] = v;
    }
  }
  return facts;
}
