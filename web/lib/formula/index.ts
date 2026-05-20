// Public API for the formula DSL. The editor UI and the metric runner both
// import from here; everything else (tokenize / parse / evaluate / suggest)
// is an implementation detail.

import { tokenize } from "./tokenize";
import { parse } from "./parse";
import { evaluate } from "./evaluate";
import type { Program, Result, Value } from "./types";
import type { EvalResult } from "./evaluate";

export type {
  FormulaError,
  Position,
  Program,
  Result,
  Value,
} from "./types";
export type { EvalResult } from "./evaluate";

export { getIdentifierAt, filterSuggestions } from "./suggest";
export { highlight, collectAssignmentTargets } from "./highlight";
export type { Segment, SegmentKind } from "./highlight";
export { extractScoreVars, extractScoreVarsFromText } from "./scoreVars";
export type { ScoreVar } from "./scoreVars";
export { extractReportVars, extractReportVarsFromText } from "./reportVars";
export { sliceFormula } from "./slice";

// Compile a script source to an AST. The editor calls this on every keystroke
// (cheap — the input fits in a textarea, the parser is non-allocating beyond
// the AST itself) so it can show parse errors live as the user types.
export function compile(src: string): Result<Program> {
  const t = tokenize(src);
  if (!t.ok) return t;
  return parse(t.value);
}

// Compile + run in one shot. Useful for tests and for the runner that the
// "Rating ESG" aggregator will use; the editor uses `compile` then a
// separate `evaluate` so it can re-run the same AST against changing input
// values without re-parsing.
export function run(
  src: string,
  inputs: Record<string, Value>,
  facts: Record<string, Value> = {},
): Result<EvalResult> {
  const compiled = compile(src);
  if (!compiled.ok) return compiled;
  return evaluate(compiled.value, inputs, facts);
}

export { evaluate };

// Names the autocomplete popover offers in addition to the user's own input
// variables. Listed here — not derived from the tokenizer / evaluator
// internals — so the UI can present them in a stable order without coupling
// to those modules' internal representation.
export const BUILTIN_FUNCTIONS: readonly string[] = [
  "min",
  "max",
  "sqrt",
  "abs",
  "floor",
  "ceil",
  "round",
  // VSME §30 emission-factor helpers. The factor values + ISPRA
  // sources live in `evaluate.ts`; this list just feeds the
  // autocomplete and the `RESERVED_NAMES` derivation, so a user
  // can't accidentally shadow `gas_m3_to_tco2` with an input.
  "gas_m3_to_tco2",
  "kwh_to_tco2_it",
];

export const KEYWORDS: readonly string[] = [
  "IF",
  "ELSE",
  "END",
  "AND",
  "OR",
  "TRUE",
  "FALSE",
  // `report` introduces a disclosure-figures list (`report = a, b`).
  // Lowercase by convention, like `score` — the parser matches it
  // case-sensitively. Listed here so it's offered by autocomplete and
  // picked up by `RESERVED_NAMES` (a metric input can't be named
  // `report` without colliding with the statement keyword).
  "report",
];

// Names the user is not allowed to give to inputs (because they'd shadow a
// keyword or built-in). The input-editor UI uses this to validate names
// before adding a new input. Comparison is case-insensitive on the user
// side, so we lowercase here for the membership check.
export const RESERVED_NAMES: ReadonlySet<string> = new Set(
  [...BUILTIN_FUNCTIONS, ...KEYWORDS].map((s) => s.toLowerCase()),
);
