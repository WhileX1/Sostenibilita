// One-off smoke test, runnable with `node --experimental-strip-types`.
// Not a unit-test framework — just a quick assertion battery to confirm
// the DSL handles the spec correctly. Delete or fold into a real test
// runner once one is added.

import assert from "node:assert/strict";
// Note: dynamic imports because tsx + .mts has trouble with named imports
// from re-exported modules; the resolved namespace works fine.
const { tokenize } = await import("./tokenize.ts");
const { parse } = await import("./parse.ts");
const { evaluate } = await import("./evaluate.ts");
const { getIdentifierAt } = await import("./suggest.ts");
type Value = number | boolean | string;

function run(src: string, inputs: Record<string, Value>) {
  const t = tokenize(src);
  if (!t.ok) return t;
  const p = parse(t.value);
  if (!p.ok) return p;
  return evaluate(p.value, inputs);
}

let passed = 0;
let failed = 0;

function check(name: string, src: string, inputs: Record<string, Value>, expected: number) {
  const r = run(src, inputs);
  if (!r.ok) {
    console.log(`FAIL ${name}: parse/eval error: ${r.error.message} at line ${r.error.pos.line}:${r.error.pos.col}`);
    failed++;
    return;
  }
  if (Math.abs(r.value.score - expected) > 1e-9) {
    console.log(`FAIL ${name}: expected score ${expected}, got ${r.value.score}`);
    failed++;
    return;
  }
  passed++;
}

function checkErr(name: string, src: string, inputs: Record<string, Value>, expectedSubstr: string) {
  const r = run(src, inputs);
  if (r.ok) {
    console.log(`FAIL ${name}: expected error containing "${expectedSubstr}", got score ${r.value.score}`);
    failed++;
    return;
  }
  if (!r.error.message.includes(expectedSubstr)) {
    console.log(`FAIL ${name}: expected error containing "${expectedSubstr}", got "${r.error.message}"`);
    failed++;
    return;
  }
  passed++;
}

// Arithmetic and precedence
check("simple", `score = 1 + 2 * 3`, {}, 7);
check("parens", `score = (1 + 2) * 3`, {}, 9);
check("unary minus", `score = -5 + 10`, {}, 5);
check("input ref", `score = x * 2`, { x: 21 }, 42);

// Calculator-style percent on + / -
check("minus 10%", `score = 100 - 10%`, {}, 90);
check("plus 10%", `score = 50 + 10%`, {}, 55);
// Chained percent: (50 - 10%) - 10% = 50 * 0.9 * 0.9 = 40.5
check("chained minus %", `score = 50 - 10% - 10%`, {}, 40.5);
// Standalone n% = n/100
check("standalone %", `score = 50%`, {}, 0.5);
check("% in mul", `score = 200 * 25%`, {}, 50);

// Comparisons + booleans + AND/OR + IF
check(
  "if true",
  `
    x = 5
    score = 0
    IF x > 3
      score = 100
    END
  `,
  {},
  100,
);
check(
  "if/else",
  `
    score = 0
    IF false
      score = 1
    ELSE
      score = 50
    END
  `,
  {},
  50,
);
check(
  "AND short-circuit (no div by zero)",
  `
    score = 0
    IF y > 0 AND x / y > 1
      score = 100
    END
  `,
  { x: 0, y: 0 },
  0,
);
check(
  "OR short-circuit",
  `
    score = 0
    IF true OR x / 0 > 1
      score = 100
    END
  `,
  { x: 1 },
  100,
);

// String equality
check(
  "string ==",
  `
    score = 0
    IF sector = "service"
      score = 80
    END
  `,
  { sector: "service" },
  80,
);

// Boolean coerces in arithmetic
check(
  "boolean times number",
  `
    score = iso_50001 * 100
  `,
  { iso_50001: true },
  100,
);

// Built-ins
check("min/max", `score = max(1, 2, min(3, 4))`, {}, 3);
check("case-insensitive function", `score = MAX(50, 0)`, {}, 50);
check("case-insensitive keyword", `
  score = 0
  if true
    score = 1
  end
`, {}, 1);

// Score is clamped to 0..100 at the boundary so out-of-range formulas
// still produce a usable rating for downstream aggregation.
check("over 100 clamps", `score = 200`, {}, 100);
check("under 0 clamps", `score = -50`, {}, 0);

// VSME §30 emission-factor helpers. Inputs round-trip through the
// score clamp, so we pick small enough conversion outputs that the
// clamp doesn't kick in and we can verify the factor itself.
//
// Natural gas: 1000 m³ * 1.98 kg CO₂/m³ = 1980 kg = 1.98 t. Score
// of 1.98 stays under 100 untouched, so the assertion checks the
// raw factor.
check(
  "gas_m3_to_tco2",
  `score = gas_m3_to_tco2(1000)`,
  {},
  1.98,
);
// Italian grid: 1000 kWh * 0.2526 kg CO₂eq/kWh = 252.6 kg = 0.2526 t.
check(
  "kwh_to_tco2_it",
  `score = kwh_to_tco2_it(1000)`,
  {},
  0.2526,
);
// Composability inside a metric formula — typical SME flow: enter
// kWh and gas m³, derive Scope 1 + 2 in tCO₂ for the score.
// 50 m³ * 1.98e-3 = 0.099 t; 100 kWh * 0.2526e-3 = 0.02526 t;
// total 0.12426 t.
check(
  "scope1+2 from raw consumption",
  `scope1 = gas_m3_to_tco2(gas_m3)
   scope2 = kwh_to_tco2_it(electricity_kwh)
   score = scope1 + scope2`,
  { gas_m3: 50, electricity_kwh: 100 },
  0.12426,
);

// The seed formula from the spec discussion. No explicit clamp — the
// evaluator clamps `score` to 0..100 at the boundary as a safety net.
check(
  "energy seed",
  `
    renewable_share = kwh_renewable / kwh_total * 100
    reduction = (kwh_previous - kwh_total) / kwh_previous * 100

    iso_bonus = 0
    IF iso_50001
      iso_bonus = 10
    END

    score = 0.6 * renewable_share + 0.4 * reduction + iso_bonus
  `,
  {
    kwh_total: 800,
    kwh_renewable: 400, // 50% renewable
    kwh_previous: 1000, // 20% reduction
    iso_50001: true,
  },
  // 0.6 * 50 + 0.4 * 20 + 10 = 30 + 8 + 10 = 48
  48,
);

// Errors
//
// A formula without `score = …` is *not* an error any more — VSME B1/B2/C1
// general-information disclosures use `formula: 'report = …'` with no score,
// and the evaluator returns `score: null` for those (see
// `evaluate.ts` "No score = … line — fine for a disclosure-only formula"
// comment). The old "missing score" test was retired together with that
// relaxation; there is no replacement positive test here because every
// other smoke test below exercises the score path implicitly.
checkErr("undef variable", `score = banana`, {}, "undefined variable 'banana'");
checkErr("div zero", `score = 10 / 0`, {}, "division by zero");
// String + math: clear "math operator needs numbers" message naming the
// offending operator and pointing the user at the only thing text supports.
checkErr("string + number", `score = "hi" + 1`, {}, "math operator and needs numbers");
checkErr("string * number", `score = "x" * 2`, {}, "math operator and needs numbers");
checkErr("string < number", `score = "a" < 1`, {}, "compares numbers, not text");
checkErr("string > string", `score = "a" > "b"`, {}, "compares numbers, not text");
checkErr("unary minus on string", `score = -"hi"`, {}, "cannot apply '-' to text");
checkErr("type mismatch =", `score = 0\nIF 1 = "1"\nscore = 2\nEND`, {}, "cannot compare");
checkErr("unterminated IF", `IF true\nscore = 1\n`, {}, "missing END");
checkErr("score must be number", `score = "hi"`, {}, "must be a number");

// Not-equal: numbers, strings, and a type-mismatch error consistent
// with `=`. Stray `!` (without `=`) gets a guided tokenizer message.
check(
  "not equal numbers true",
  `score = 0\nIF a != b\n  score = 100\nEND`,
  { a: 1, b: 2 },
  100,
);
check(
  "not equal numbers false",
  `score = 0\nIF a != b\n  score = 100\nEND`,
  { a: 5, b: 5 },
  0,
);
check(
  "not equal strings",
  `score = 0\nIF sector != "service"\n  score = 70\nEND`,
  { sector: "industry" },
  70,
);
checkErr(
  "type mismatch !=",
  `score = 0\nIF 1 != "1"\nscore = 2\nEND`,
  {},
  "cannot compare",
);
checkErr(
  "stray bang",
  `score = a\nIF a ! b\n  score = 1\nEND`,
  { a: 1, b: 1 },
  "'!='",
);

// extractScoreVars — sign extraction + fallback path
{
  const { extractScoreVars } = await import("./scoreVars.ts");
  const compile = (src: string) => {
    const t = tokenize(src);
    if (!t.ok) throw new Error("tokenize failed");
    const p = parse(t.value);
    if (!p.ok) throw new Error("parse failed");
    return p.value;
  };

  // Plain chain of additions: all signs +1.
  {
    const vars = extractScoreVars(compile("score = a + b + c"));
    assert.deepEqual(vars, [
      { name: "a", sign: 1 },
      { name: "b", sign: 1 },
      { name: "c", sign: 1 },
    ]);
    passed++;
  }
  // Mixed `+` and `−`.
  {
    const vars = extractScoreVars(compile("score = a + b - c"));
    assert.deepEqual(vars, [
      { name: "a", sign: 1 },
      { name: "b", sign: 1 },
      { name: "c", sign: -1 },
    ]);
    passed++;
  }
  // Unary minus at the head.
  {
    const vars = extractScoreVars(compile("score = -a + b"));
    assert.deepEqual(vars, [
      { name: "a", sign: -1 },
      { name: "b", sign: 1 },
    ]);
    passed++;
  }
  // Parens flip the sign of every term inside.
  {
    const vars = extractScoreVars(compile("score = a - (b + c)"));
    assert.deepEqual(vars, [
      { name: "a", sign: 1 },
      { name: "b", sign: -1 },
      { name: "c", sign: -1 },
    ]);
    passed++;
  }
  // Complex expression: falls back to all-positive collection.
  {
    const vars = extractScoreVars(compile("score = 2 * a + b"));
    assert.deepEqual(vars, [
      { name: "a", sign: 1 },
      { name: "b", sign: 1 },
    ]);
    passed++;
  }
  // No `score = …`: empty list.
  {
    const vars = extractScoreVars(compile("x = 1"));
    assert.deepEqual(vars, []);
    passed++;
  }
  // Numeric-only score: empty list (no Idents to slide).
  {
    const vars = extractScoreVars(compile("score = 50"));
    assert.deepEqual(vars, []);
    passed++;
  }
  // Self-reference is excluded.
  {
    const vars = extractScoreVars(compile("score = a + score"));
    // Top-level form is `Ident a + Ident score` — the score-self ref
    // makes flatten return null (we reject it as a term), so we fall
    // back to all-positive collection where `score` is filtered.
    assert.deepEqual(vars, [{ name: "a", sign: 1 }]);
    passed++;
  }
}

// Autocomplete helper
{
  const src = "score = kwh_re";
  const r = getIdentifierAt(src, src.length);
  assert.equal(r.prefix, "kwh_re");
  assert.equal(r.start, 8);
  assert.equal(r.end, 14);
  passed++;
}
{
  const r = getIdentifierAt("score = 12", 10);
  assert.equal(r.prefix, ""); // inside number, not identifier
  passed++;
}

// extractScoreVarsFromText — tier 1 (full compile), tier 2 (line
// isolation), and tier 3 (regex fallback).
const { extractScoreVarsFromText } = await import("./scoreVars.ts");
{
  const r = extractScoreVarsFromText(`a = 1\nscore = a + b - c`);
  assert.deepEqual(r, [
    { name: "a", sign: 1 },
    { name: "b", sign: 1 },
    { name: "c", sign: -1 },
  ]);
  passed++;
}
{
  // Unrelated line broken (missing END) — line-isolated parse rescues
  // the score variables with signs preserved.
  const src = `IF cond\n  bad = 1\nscore = a - b`;
  const r = extractScoreVarsFromText(src);
  assert.deepEqual(r, [
    { name: "a", sign: 1 },
    { name: "b", sign: -1 },
  ]);
  passed++;
}
{
  // Score line itself in flight (`score = a + `) — regex fallback,
  // signs degrade to all positive but variables still surface.
  const r = extractScoreVarsFromText(`score = a + b + `);
  assert.deepEqual(r, [
    { name: "a", sign: 1 },
    { name: "b", sign: 1 },
  ]);
  passed++;
}
{
  // No score line → empty.
  const r = extractScoreVarsFromText(`a = 1`);
  assert.deepEqual(r, []);
  passed++;
}
{
  // Reserved names (keywords / builtins) inside the regex tier must
  // not show up as fake slider rows.
  const r = extractScoreVarsFromText(`score = sqrt(a) + max(b, c) +`);
  assert.deepEqual(r.map((v) => v.name).sort(), ["a", "b", "c"]);
  passed++;
}

// report = … — a declarative disclosure list. It must not affect the
// score, must be allowed inside IF, and the parser must reject a list
// that isn't a clean chain of identifiers.
check("report line does not affect score", `report = a\nscore = a`, { a: 50 }, 50);
check(
  "report inside IF does not affect score",
  `score = 7\nIF true\n  report = score\nEND`,
  {},
  7,
);
checkErr("empty report list", `report =\nscore = 1`, {}, "expected a variable name");
checkErr("report non-identifier", `report = 5\nscore = 1`, {}, "expected a variable name");
checkErr(
  "report trailing operator",
  `report = a +\nscore = a`,
  { a: 1 },
  "after report list",
);

// extractReportVars + extractReportVarsFromText — the report-side twin
// of the score-vars extraction, three-tier text fallback included.
{
  const { extractReportVars, extractReportVarsFromText } = await import(
    "./reportVars.ts"
  );
  const compileProg = (src: string) => {
    const t = tokenize(src);
    if (!t.ok) throw new Error(`tokenize failed: ${t.error.message}`);
    const p = parse(t.value);
    if (!p.ok) throw new Error(`parse failed: ${p.error.message}`);
    return p.value;
  };

  // Plain comma-separated list.
  assert.deepEqual(extractReportVars(compileProg("report = a, b, c")), [
    "a",
    "b",
    "c",
  ]);
  passed++;

  // No `report = …` → empty list.
  assert.deepEqual(extractReportVars(compileProg("score = 1")), []);
  passed++;

  // Last `report = …` wins; an IF-nested one is reachable via the walk.
  {
    const prog = compileProg(
      `report = a\nIF true\n  report = a, b\nEND\nscore = 1`,
    );
    assert.deepEqual(extractReportVars(prog), ["a", "b"]);
    passed++;
  }

  // Duplicate names collapse to one disclosure row.
  assert.deepEqual(extractReportVars(compileProg("report = a, b, a")), [
    "a",
    "b",
  ]);
  passed++;

  // Text tier 1 — full compile.
  assert.deepEqual(
    extractReportVarsFromText(`x = 1\nreport = x, y\nscore = x`),
    ["x", "y"],
  );
  passed++;

  // Text tier 2 — an unrelated line is broken (missing END), but the
  // `report = …` line is isolated and parsed on its own.
  assert.deepEqual(
    extractReportVarsFromText(`IF cond\n  bad = 1\nreport = a, b`),
    ["a", "b"],
  );
  passed++;

  // Text tier 3 — the report line itself is in flight (`report = a, b, `).
  assert.deepEqual(extractReportVarsFromText(`report = a, b, `), ["a", "b"]);
  passed++;

  // No `report = …` line at all → empty.
  assert.deepEqual(extractReportVarsFromText(`score = a`), []);
  passed++;
}

// sliceFormula — backward static slicing + AST pretty-printer.
{
  const { sliceFormula } = await import("./slice.ts");
  const compileProg = (src: string) => {
    const t = tokenize(src);
    if (!t.ok) throw new Error(`tokenize failed: ${t.error.message}`);
    const p = parse(t.value);
    if (!p.ok) throw new Error(`parse failed: ${p.error.message}`);
    return p.value;
  };

  // Score slice keeps only what feeds `score`; report slice only what
  // feeds the report figures — `a` and `b` are distinct between them.
  {
    const prog = compileProg(`a = x + 1\nb = x + 2\nscore = a\nreport = b`);
    assert.equal(sliceFormula(prog, ["score"], false), `a = x + 1\nscore = a`);
    assert.equal(sliceFormula(prog, ["b"], true), `b = x + 2\nreport = b`);
    passed++;
  }

  // A shared intermediate appears in both slices (the "ripetuti" case).
  {
    const prog = compileProg(`s = x / 2\nscore = s\nreport = s`);
    assert.equal(sliceFormula(prog, ["score"], false), `s = x / 2\nscore = s`);
    assert.equal(sliceFormula(prog, ["s"], true), `s = x / 2\nreport = s`);
    passed++;
  }

  // An IF survives in the slice, with its condition, when a needed
  // assignment lives inside it.
  {
    const prog = compileProg(
      `bonus = 0\nIF flag\n  bonus = 10\nEND\nscore = bonus`,
    );
    assert.equal(
      sliceFormula(prog, ["score"], false),
      `bonus = 0\nIF flag\n  bonus = 10\nEND\nscore = bonus`,
    );
    passed++;
  }

  // The sliced score formula re-compiles and evaluates to the same
  // number — dead code (`b`) is dropped without changing the result.
  {
    const prog = compileProg(`a = x + 1\nb = x + 99\nscore = a`);
    const r = run(sliceFormula(prog, ["score"], false), { x: 9 });
    assert.ok(r.ok && r.value.score === 10);
    passed++;
  }

  // The pretty-printer keeps parentheses only where dropping them
  // would change how the source re-parses.
  {
    const prog = compileProg(`score = (a + b) * c - d`);
    assert.equal(
      sliceFormula(prog, ["score"], false),
      `score = (a + b) * c - d`,
    );
    passed++;
  }
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
