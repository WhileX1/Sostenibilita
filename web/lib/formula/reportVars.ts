// Extract the identifier list declared by `report = …` — the variables
// a metric surfaces as *disclosure figures* in the CSRD report,
// independent of the score.
//
// This is the report-side twin of `scoreVars.ts`, but simpler: a report
// list is a plain comma-separated list of identifiers, so there are no
// `+`/`−` signs to lift and no additive-chain flattening to do. The
// reporting layer reads the names, looks each one up in the evaluated
// formula scope, and prints "name = value" — the score machinery
// (sliders, ranges, weights) never touches them.

import { tokenize } from "./tokenize";
import { parse } from "./parse";
import type { Program, Statement } from "./types";

// Walk the program for `report` statements and return the names of the
// last one. Multiple `report = …` declarations are allowed (e.g. one
// per IF branch) — the last in AST order wins, mirroring how the
// evaluator's last-write-wins applies to `score = …`. No `report = …`
// at all yields an empty list and the report simply shows no
// disclosure figures for that metric.
export function extractReportVars(program: Program): string[] {
  let last: string[] | null = null;
  visitStatements(program.body, (stmt) => {
    if (stmt.kind === "Report") last = stmt.names;
  });
  if (last === null) return [];
  return dedupeFirst(last);
}

// Preserve first-appearance order; a name repeated in the same list
// (`report = a, b, a`) collapses to a single disclosure row.
function dedupeFirst(names: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const n of names) {
    if (seen.has(n)) continue;
    seen.add(n);
    out.push(n);
  }
  return out;
}

function visitStatements(stmts: Statement[], f: (s: Statement) => void): void {
  for (const s of stmts) {
    f(s);
    if (s.kind === "If") {
      visitStatements(s.thenBranch, f);
      visitStatements(s.elseBranch, f);
    }
  }
}

// Source-text equivalent of `extractReportVars` that survives parse
// errors elsewhere in the formula — the same three-tier fallback
// `extractScoreVarsFromText` uses, so the metric editor's report
// preview stays populated while the user is mid-edit on an unrelated
// broken line:
//
//   1. **Full compile** — best signal; captures every `report = …`.
//   2. **Line-isolated compile** — when the whole formula won't parse,
//      tokenize + parse just the last `report = …` line.
//   3. **Regex fallback** — when even that line is in flight, pull
//      every identifier-shaped token out of the RHS.
//
// Simpler than the score equivalent: with no signs to recover, every
// tier produces the same plain `string[]`.
export function extractReportVarsFromText(src: string): string[] {
  const tokens = tokenize(src);
  if (tokens.ok) {
    const program = parse(tokens.value);
    if (program.ok) return extractReportVars(program.value);
  }

  // Find the last line that starts with `report =` (modulo whitespace).
  const lines = src.split("\n");
  let lastReportLine: string | null = null;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (/^\s*report\s*=/.test(lines[i])) {
      lastReportLine = lines[i];
      break;
    }
  }
  if (lastReportLine === null) return [];

  // Tier 2 — parse just that line.
  const lineTokens = tokenize(lastReportLine);
  if (lineTokens.ok) {
    const lineProgram = parse(lineTokens.value);
    if (lineProgram.ok) return extractReportVars(lineProgram.value);
  }

  // Tier 3 — regex over the RHS. The line starts with `report =` (we
  // filtered for it), so split on the first `=` and scan what's right.
  const eqAt = lastReportLine.indexOf("=");
  if (eqAt < 0) return [];
  return collectIdentifiersFromText(lastReportLine.slice(eqAt + 1));
}

// Pull every identifier-shaped token out of a string, dedupe, drop
// reserved names. String literals are stripped first so an
// identifier-shaped substring inside quotes isn't mistaken for a
// reference.
function collectIdentifiersFromText(rhs: string): string[] {
  const stripped = rhs
    .replace(/"(?:\\.|[^"\\])*"/g, "")
    .replace(/'(?:\\.|[^'\\])*'/g, "");
  const matches = stripped.match(/[a-zA-Z_][a-zA-Z0-9_]*/g) ?? [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of matches) {
    if (seen.has(raw)) continue;
    if (RESERVED_LOWERCASE.has(raw.toLowerCase())) continue;
    seen.add(raw);
    out.push(raw);
  }
  return out;
}

// DSL keywords + built-in function names — the regex fallback must not
// surface these as fake disclosure figures.
const RESERVED_LOWERCASE: ReadonlySet<string> = new Set([
  "if",
  "else",
  "end",
  "and",
  "or",
  "true",
  "false",
  "report",
  "min",
  "max",
  "sqrt",
  "abs",
  "floor",
  "ceil",
  "round",
]);
