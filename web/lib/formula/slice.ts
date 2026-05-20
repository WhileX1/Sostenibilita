// Backward static slicing for the formula DSL.
//
// Given a compiled program and a set of *sink* variables, this returns
// the subset of the formula that contributes to computing those sinks,
// re-rendered as text. The Reporting CSRD window uses it to show two
// distinct formulas per metric: the slice that computes `score`, and
// the slice that computes the `report = …` disclosure figures. A
// statement needed by both appears in both — the slices are computed
// independently and may overlap.
//
// Slicing is well-bounded here because the DSL has no loops and no
// user-defined functions: the dependency closure always terminates,
// and a plain backward reachability over the AST is exact enough.
//
//   1. Index every `Assign` with the IF conditions that enclose it.
//   2. From the sink set, run a fixpoint: an Assign whose target is a
//      needed variable is itself needed, and pulls the identifiers on
//      its right-hand side — plus the identifiers in every enclosing
//      IF condition (whether the assignment runs depends on them) —
//      into the needed-variable set.
//   3. Rebuild the statement tree keeping only needed statements; an
//      IF survives iff a branch still has content, with empty branches
//      pruned.
//
// The kept tree is then pretty-printed back to source text. The
// printer normalizes whitespace (the report is a document, not the
// user's editor), and is precedence-aware so parentheses are inserted
// exactly where the parse would otherwise differ.

import type { BinaryOp, Expr, Program, Statement } from "./types";

type AssignStmt = Extract<Statement, { kind: "Assign" }>;

// Slice `program` down to the statements needed to compute `sinkVars`
// and return the result as formula text. `keepReport` controls whether
// `report = …` declarations are retained — true for the disclosure
// slice (the `report` line is its output line), false for the score
// slice (where it's irrelevant). Returns "" when nothing is needed.
export function sliceFormula(
  program: Program,
  sinkVars: Iterable<string>,
  keepReport: boolean,
): string {
  const neededStmts = computeNeededStatements(
    program.body,
    sinkVars,
    keepReport,
  );
  const kept = rebuild(program.body, neededStmts, keepReport);
  return printStatements(kept, "");
}

// Phase 1 + 2's first half: the fixpoint that decides which `Assign`
// statements are needed. Returns the set of needed `Assign` nodes —
// `If` and `Report` retention is derived structurally in `rebuild`.
function computeNeededStatements(
  body: Statement[],
  sinkVars: Iterable<string>,
  includeReportConds: boolean,
): Set<Statement> {
  const neededVars = new Set<string>(sinkVars);
  const neededStmts = new Set<Statement>();

  // Index every Assign with its enclosing IF conditions. Also collect
  // the conditions enclosing each `report` statement: when the
  // disclosure slice keeps a conditional `report = …`, its guards
  // must be computable too, so their variables seed `neededVars`.
  const assigns: { stmt: AssignStmt; conds: Expr[] }[] = [];
  const reportConds: Expr[] = [];
  const index = (stmts: Statement[], conds: Expr[]): void => {
    for (const s of stmts) {
      if (s.kind === "Assign") {
        assigns.push({ stmt: s, conds });
      } else if (s.kind === "Report") {
        if (conds.length > 0) reportConds.push(...conds);
      } else {
        const inner = [...conds, s.cond];
        index(s.thenBranch, inner);
        index(s.elseBranch, inner);
      }
    }
  };
  index(body, []);

  if (includeReportConds) {
    for (const c of reportConds) {
      for (const id of identsOf(c)) neededVars.add(id);
    }
  }

  // Fixpoint: keep sweeping the assignment index until a pass adds
  // nothing new. `neededVars` and `neededStmts` only ever grow, and
  // both are bounded by the formula's identifier / statement counts,
  // so this terminates — a self-referential `x = x + 1` just re-adds
  // names already present.
  let changed = true;
  while (changed) {
    changed = false;
    for (const { stmt, conds } of assigns) {
      if (!neededVars.has(stmt.name)) continue;
      if (!neededStmts.has(stmt)) {
        neededStmts.add(stmt);
        changed = true;
      }
      for (const id of identsOf(stmt.expr)) {
        if (!neededVars.has(id)) {
          neededVars.add(id);
          changed = true;
        }
      }
      for (const c of conds) {
        for (const id of identsOf(c)) {
          if (!neededVars.has(id)) {
            neededVars.add(id);
            changed = true;
          }
        }
      }
    }
  }
  return neededStmts;
}

// Phase 2's second half: rebuild the statement tree, keeping only
// needed Assigns, IFs that still carry content, and — when asked —
// `report` declarations. Empty IF branches are dropped; an IF with
// both branches empty disappears entirely.
function rebuild(
  body: Statement[],
  neededStmts: Set<Statement>,
  keepReport: boolean,
): Statement[] {
  const out: Statement[] = [];
  for (const s of body) {
    if (s.kind === "Assign") {
      if (neededStmts.has(s)) out.push(s);
    } else if (s.kind === "Report") {
      if (keepReport) out.push(s);
    } else {
      const thenBranch = rebuild(s.thenBranch, neededStmts, keepReport);
      const elseBranch = rebuild(s.elseBranch, neededStmts, keepReport);
      if (thenBranch.length > 0 || elseBranch.length > 0) {
        out.push({ ...s, thenBranch, elseBranch });
      }
    }
  }
  return out;
}

// Every identifier referenced anywhere inside an expression.
function identsOf(e: Expr): string[] {
  const out: string[] = [];
  const walk = (n: Expr): void => {
    switch (n.kind) {
      case "Ident":
        out.push(n.name);
        return;
      case "Call":
        for (const a of n.args) walk(a);
        return;
      case "Unary":
        walk(n.operand);
        return;
      case "Percent":
        walk(n.value);
        return;
      case "Binary":
        walk(n.left);
        walk(n.right);
        return;
      case "NumLit":
      case "StrLit":
      case "BoolLit":
        return;
    }
  };
  walk(e);
  return out;
}

// --- Pretty-printer -------------------------------------------------

// Precedence levels, mirroring parse.ts's climbing order: higher binds
// tighter. Used to decide when a sub-expression needs parentheses.
const P_OR = 1;
const P_AND = 2;
const P_CMP = 3;
const P_ADD = 4;
const P_MUL = 5;
const P_UNARY = 6;
const P_PERCENT = 7;
const P_PRIMARY = 8;

const BINARY_PREC: Record<BinaryOp, number> = {
  OR: P_OR,
  AND: P_AND,
  "=": P_CMP,
  "!=": P_CMP,
  "<": P_CMP,
  ">": P_CMP,
  "+": P_ADD,
  "-": P_ADD,
  "*": P_MUL,
  "/": P_MUL,
};

function exprPrec(e: Expr): number {
  switch (e.kind) {
    case "Binary":
      return BINARY_PREC[e.op];
    case "Unary":
      return P_UNARY;
    case "Percent":
      return P_PERCENT;
    case "NumLit":
    case "StrLit":
    case "BoolLit":
    case "Ident":
    case "Call":
      return P_PRIMARY;
  }
}

// Print an expression, wrapping it in parentheses when its precedence
// is below the context's minimum (i.e. when omitting them would change
// how the source re-parses).
function printExpr(e: Expr, minPrec: number): string {
  const text = renderExpr(e);
  return exprPrec(e) < minPrec ? `(${text})` : text;
}

function renderExpr(e: Expr): string {
  switch (e.kind) {
    case "NumLit":
      return String(e.value);
    case "StrLit":
      return JSON.stringify(e.value);
    case "BoolLit":
      return e.value ? "true" : "false";
    case "Ident":
      return e.name;
    case "Call":
      return `${e.name}(${e.args.map((a) => printExpr(a, P_OR)).join(", ")})`;
    case "Unary":
      // Unary minus; the operand binds at least as tightly as unary.
      return `-${printExpr(e.operand, P_UNARY)}`;
    case "Percent":
      return `${printExpr(e.value, P_PERCENT)}%`;
    case "Binary": {
      const p = BINARY_PREC[e.op];
      // Left-associative: the left child may share the operator's
      // precedence without parens, the right child must bind tighter
      // (`a - (b - c)` ≠ `a - b - c`).
      const left = printExpr(e.left, p);
      const right = printExpr(e.right, p + 1);
      // `BinaryOp` values are already the exact source spelling
      // (`+`, `!=`, `AND`, …), so the op doubles as its own text.
      return `${left} ${e.op} ${right}`;
    }
  }
}

function printStatements(stmts: Statement[], indent: string): string {
  const lines: string[] = [];
  for (const s of stmts) {
    if (s.kind === "Assign") {
      lines.push(`${indent}${s.name} = ${printExpr(s.expr, P_OR)}`);
    } else if (s.kind === "Report") {
      lines.push(`${indent}report = ${s.names.join(", ")}`);
    } else {
      lines.push(`${indent}IF ${printExpr(s.cond, P_OR)}`);
      const thenText = printStatements(s.thenBranch, `${indent}  `);
      if (thenText) lines.push(thenText);
      if (s.elseBranch.length > 0) {
        lines.push(`${indent}ELSE`);
        const elseText = printStatements(s.elseBranch, `${indent}  `);
        if (elseText) lines.push(elseText);
      }
      lines.push(`${indent}END`);
    }
  }
  return lines.join("\n");
}
