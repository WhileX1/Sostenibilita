"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from "react";
import { useTheme } from "@/lib/themes";
import { useButtonState } from "@/lib/ui/useButtonState";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  hydrate,
  parseExportedState,
  serializeExportedState,
} from "@/store/persist/persist";
import {
  DISCLOSURE_METRICS,
  SCORED_METRICS,
  getFacts,
} from "@/lib/scoring/config";
import {
  computeMetricRating,
  normalizeToPercent,
  DEFAULT_RANGE,
  DEFAULT_VAR_WEIGHT,
} from "@/lib/scoring/rating";
import {
  compile,
  evaluate,
  extractReportVars,
  extractScoreVars,
  sliceFormula,
  type Value,
} from "@/lib/formula";
import { AREAS, type WindowArea } from "@/lib/windows/registry";
import type {
  FileRef,
  MetricConfig,
  VarRange,
} from "@/store/slices/metricsSlice";
import { getTableSchemas, type TableSchema } from "@/lib/guided/tables";
import {
  applyAttachments,
  downloadAttachment,
  getAttachment,
  openAttachment,
  serializeAttachments,
  formatBytes,
} from "@/store/persist/attachments";
import { DownloadIcon } from "@/lib/ui/icons";
import { COLORS } from "@/lib/themes/tokens";

// Areas with scored metrics that get per-area rating sections. Objective
// is excluded (its windows are outputs / configuration); General is
// excluded because its VSME B1/B2/C1 disclosures are unscored and
// instead rendered in their own General Information block ahead of the
// per-area sections.
const SCORED_AREAS: WindowArea[] = AREAS.filter(
  (a) => a !== "Objective" && a !== "General",
);

// ESRS metadata now lives on the registry entry itself — see
// `WindowDefinition.esrs`. Sourced from there (not duplicated here)
// so a metric's standards anchor is defined once. The "Topics not
// assessed" disclosure block is derived dynamically from the metrics
// flagged `isMaterial: false` in the slice — no separate hardcoded
// list to keep in sync.

type ReportStyles = ReturnType<
  typeof useTheme
>["theme"]["pages"]["objective"]["reportingCsrd"];

interface ComponentBreakdown {
  name: string;
  sign: 1 | -1;
  range: VarRange;
  raw: number | null;
  rawDisplay: string;
  normalized: number | null;
  weight: number;
  share: number;
}

// One disclosure figure: a variable named in the metric's `report = …`
// line, with the value it evaluated to. `label` is the input's
// human-facing label when the variable is an input, otherwise the bare
// identifier (computed variables have no label).
interface DisclosureFigure {
  name: string;
  label: string;
  value: Value | undefined;
}

interface MetricEvalData {
  config: MetricConfig;
  rating: number | null;
  components: ComponentBreakdown[];
  // Variables from `report = …` — disclosure figures shown in the
  // report independently of the score. Empty when the metric declares
  // no `report = …` line, or when the formula doesn't evaluate.
  disclosures: DisclosureFigure[];
  // Backward slices of the formula. `scoreFormula` is the subset that
  // computes `score`; `reportFormula` the subset computing the
  // `report = …` figures. The two are independent slices of the same
  // source and may share statements. `scoreFormula` is "" when the
  // formula doesn't compile (the report falls back to the raw source);
  // `reportFormula` is null when the metric declares no `report = …`.
  scoreFormula: string;
  reportFormula: string | null;
}

// Walks a metric's formula AST to produce everything the report
// needs about it: the rating, the per-component breakdown (raw value,
// normalized %, share % of slider weight). Returns `null` when the
// formula doesn't compile or evaluate — the report renders a "no data"
// row in that case rather than skipping silently.
//
// `facts` carries shared business values published by other metrics
// (Company Profile, today). Threaded through `evaluate` and
// `computeMetricRating` so the report's per-metric numbers stay
// consistent with what the editor and RatingEsg show.
function evaluateMetric(
  config: MetricConfig,
  facts: Record<string, Value>,
): MetricEvalData {
  const compiled = compile(config.formula);
  if (!compiled.ok)
    return {
      config,
      rating: null,
      components: [],
      disclosures: [],
      scoreFormula: "",
      reportFormula: null,
    };
  // The formula slices work off the AST alone — they're available even
  // when evaluation later fails. `scoreFormula` keeps everything that
  // feeds `score`; `reportFormula` everything that feeds the
  // `report = …` figures (null when the metric declares none).
  const reportVarNames = extractReportVars(compiled.value);
  const scoreFormula = sliceFormula(compiled.value, ["score"], false);
  const reportFormula =
    reportVarNames.length > 0
      ? sliceFormula(compiled.value, reportVarNames, true)
      : null;
  const evalRes = evaluate(compiled.value, config.values, facts);
  if (!evalRes.ok)
    return {
      config,
      rating: null,
      components: [],
      disclosures: [],
      scoreFormula,
      reportFormula,
    };
  const scoreVars = extractScoreVars(compiled.value);
  const totalWeight = scoreVars.reduce(
    (sum, { name }) =>
      sum + (config.weights[name] ?? DEFAULT_VAR_WEIGHT),
    0,
  );
  const components: ComponentBreakdown[] = scoreVars.map(({ name, sign }) => {
    const range = config.ranges[name] ?? DEFAULT_RANGE;
    const weight = config.weights[name] ?? DEFAULT_VAR_WEIGHT;
    const share = totalWeight === 0 ? 0 : (weight / totalWeight) * 100;
    const v = evalRes.value.scope[name];
    let raw: number | null = null;
    if (typeof v === "number") raw = v;
    else if (typeof v === "boolean") raw = v ? 1 : 0;
    let normalized: number | null = null;
    if (raw !== null) {
      let n = normalizeToPercent(raw, range);
      if (sign === -1) n = 100 - n;
      normalized = n;
    }
    return {
      name,
      sign,
      range,
      raw,
      rawDisplay: formatComponentRaw(v),
      normalized,
      weight,
      share,
    };
  });
  // Disclosure figures from `report = …`. The variables are looked up
  // in the evaluated scope; an input also carries its human label so
  // the report reads "Total consumption (kWh/year)" rather than the
  // raw identifier. Score components and disclosure figures may
  // overlap — a variable can be both weighted in `score` and disclosed
  // in `report` — and that's fine: the two tables answer different
  // questions (how the score was built vs. raw figures for the reader).
  const inputByName = new Map(config.inputs.map((i) => [i.name, i]));
  const disclosures: DisclosureFigure[] = reportVarNames.map((name) => ({
    name,
    label: inputByName.get(name)?.label ?? name,
    value: evalRes.value.scope[name],
  }));
  return {
    config,
    rating: computeMetricRating(config, facts),
    components,
    disclosures,
    scoreFormula,
    reportFormula,
  };
}

function formatComponentRaw(v: Value | undefined): string {
  if (v === undefined) return "—";
  if (typeof v === "number") {
    if (Number.isInteger(v)) return v.toLocaleString("en-US");
    return v.toFixed(4).replace(/\.?0+$/, "");
  }
  if (typeof v === "boolean") return v ? "true" : "false";
  return JSON.stringify(v);
}

function formatInputValue(v: Value | undefined): string {
  if (v === undefined) return "—";
  if (typeof v === "number") {
    if (Number.isInteger(v)) return v.toLocaleString("en-US");
    return v.toFixed(2).replace(/\.?0+$/, "");
  }
  if (typeof v === "boolean") return v ? "Yes" : "No";
  return v;
}

function formatRange(r: VarRange): string {
  return `${formatNumber(r.min)} – ${formatNumber(r.max)}`;
}

function formatNumber(n: number): string {
  if (Number.isInteger(n)) return String(n);
  return n.toFixed(4).replace(/\.?0+$/, "");
}

// One-sentence factual narrative per metric. Picks components by their
// weighted impact on the metric's score, not by raw normalized %:
//
//   rating = Σ (share_i / 100) × normalized_i
//
// so each component contributes `share × normalized / 100` rating points
// and could add `share × (100 − normalized) / 100` more if it reached
// 100%. "Highest contribution" = max of the former, "Greatest improvement
// opportunity" = max of the latter. Ranking on raw normalized would
// mislabel a low-weight 90% component as the biggest contributor and a
// low-weight 10% component as the biggest opportunity — neither moves
// the metric's score much.
function narrativeFor(data: MetricEvalData): string {
  if (data.rating === null) {
    return "No rating available — the formula does not currently evaluate.";
  }
  const usable = data.components.filter((c) => c.normalized !== null);
  if (usable.length === 0) {
    return `Score: ${Math.round(data.rating)}/100.`;
  }
  const withImpact = usable.map((c) => ({
    c,
    contribution: (c.share * c.normalized!) / 100,
    uplift: (c.share * (100 - c.normalized!)) / 100,
  }));
  const score = Math.round(data.rating);
  // Genuinely single-component metric — describe its normalized level
  // directly, since "highest" / "biggest opportunity" carry no
  // information when there's nothing to rank against.
  if (usable.length === 1) {
    const only = usable[0];
    return `Score: ${score}/100. Single component: ${only.name} (${Math.round(only.normalized!)}% normalized).`;
  }
  // Pick winners by impact, then collect any ties within a half-point
  // of the leader so the sentence reads "A, B (~17 pts each)" instead
  // of silently dropping equally-weighted components.
  const maxContribution = Math.max(...withImpact.map((x) => x.contribution));
  const maxUplift = Math.max(...withImpact.map((x) => x.uplift));
  const topTies = withImpact.filter(
    (x) => x.contribution >= maxContribution - 0.5,
  );
  const bottomTies = withImpact.filter((x) => x.uplift >= maxUplift - 0.5);
  const topNames = topTies.map((x) => x.c.name).join(", ");
  const bottomNames = bottomTies.map((x) => x.c.name).join(", ");
  const ptsEach = topTies.length > 1 ? " each" : "";
  const upliftEach = bottomTies.length > 1 ? " each" : "";
  // Metric maxed out — no headroom left on any component, the
  // "opportunity" phrasing would print ~0 pts and read as noise.
  if (maxUplift < 0.5) {
    return `Score: ${score}/100. All components at their maximum.`;
  }
  // Mirror case — nothing is delivering yet (raw inputs near 0
  // across the board). Skip the contribution clause and lead with
  // the opportunity, which is where the action is.
  if (maxContribution < 0.5) {
    return `Score: ${score}/100. Greatest improvement opportunity: ${bottomNames} (~${Math.round(maxUplift)} pts to gain${upliftEach}).`;
  }
  return `Score: ${score}/100. Highest contribution: ${topNames} (~${Math.round(maxContribution)} pts of the score${ptsEach}). Greatest improvement opportunity: ${bottomNames} (~${Math.round(maxUplift)} pts to gain${upliftEach}).`;
}

// Aggregates rating × materiality for a list of metric evaluations.
// Same null-skip semantics as `RatingEsg`'s aggregator: a metric with
// no rating is removed from both the numerator and the denominator
// rather than zeroing out the overall.
function aggregateRows(
  rows: { rating: number | null; weight: number }[],
): { rating: number | null; weight: number } {
  let weighted = 0;
  let total = 0;
  for (const r of rows) {
    if (r.rating === null) continue;
    weighted += r.rating * r.weight;
    total += r.weight;
  }
  if (total === 0) return { rating: null, weight: 0 };
  return { rating: weighted / total, weight: total };
}

export default function ReportingCsrd() {
  const { theme } = useTheme();
  const styles = theme.pages.objective.reportingCsrd;
  const metricsById = useAppSelector((s) => s.metrics.byId);
  const materiality = useAppSelector((s) => s.esg.weights);

  // Shared facts from fact-source metrics, threaded into every
  // per-metric evaluation so the report's numbers reconcile with what
  // the editor and Rating ESG show.
  const facts = useMemo(() => getFacts(metricsById), [metricsById]);

  // Compute everything once. Cheap (sub-ms per metric on the seed
  // formulas) and it lets the children read from a single computed
  // structure rather than each repeating the compile/evaluate dance.
  const reportRows = useMemo(() => {
    return SCORED_METRICS.map((m) => {
      const data = evaluateMetric(metricsById[m.id], facts);
      const weight = materiality[m.id] ?? 0;
      return { meta: m, data, weight };
    });
  }, [metricsById, materiality, facts]);

  // Split the rows up-front by materiality. Material rows feed the
  // executive summary, the materiality table, and the per-area
  // sections. Non-material rows feed the "Topics not assessed"
  // disclosure block — each carries the user's free-form reason.
  const materialRows = useMemo(
    () => reportRows.filter((r) => r.data.config.isMaterial),
    [reportRows],
  );
  const notAssessedRows = useMemo(
    () => reportRows.filter((r) => !r.data.config.isMaterial),
    [reportRows],
  );

  // VSME B1/B2/C1 disclosure rows — captured via the metric editor but
  // excluded from the materiality-weighted scoring. Rendered ahead of
  // the per-area sections so the statement reads in VSME order
  // (Basis-for-preparation first, then practices/policies/strategy,
  // then the scored topics).
  const disclosureRows = useMemo(() => {
    return DISCLOSURE_METRICS.map((m) => ({
      meta: m,
      config: metricsById[m.id],
    }));
  }, [metricsById]);

  // Every file attached as evidence, across both scored metrics and
  // disclosure entries — feeds the "Supporting documents" appendix at
  // the end of the report. Since v6 every attachment lives in the
  // metric-level `documents` list (a single drop zone per page); the
  // previous per-input attachment column is gone, and so is the
  // `inputLabel` axis the annex used to render.
  const attachmentRows = useMemo<AttachmentRow[]>(() => {
    const rows: AttachmentRow[] = [];
    const entries = [
      ...disclosureRows.map((r) => ({
        title: r.meta.title,
        documents: r.config?.documents ?? [],
      })),
      ...reportRows.map((r) => ({
        title: r.meta.title,
        documents: r.data.config.documents ?? [],
      })),
    ];
    for (const entry of entries) {
      for (const doc of entry.documents) {
        rows.push({
          metricTitle: entry.title,
          attachment: doc,
        });
      }
    }
    return rows;
  }, [reportRows, disclosureRows]);

  const totalMateriality = materialRows.reduce(
    (sum, r) => (r.data.rating === null ? sum : sum + r.weight),
    0,
  );

  const overall = useMemo(
    () => aggregateRows(materialRows.map((r) => ({ rating: r.data.rating, weight: r.weight }))),
    [materialRows],
  );

  const areaSummaries = useMemo(() => {
    return SCORED_AREAS.map((area) => {
      const inArea = materialRows.filter((r) => r.meta.area === area);
      const agg = aggregateRows(
        inArea.map((r) => ({ rating: r.data.rating, weight: r.weight })),
      );
      return { area, ...agg };
    });
  }, [materialRows]);

  const generatedAt = useMemo(() => {
    // Locale-stable ISO date — the report should read the same regardless
    // of where the user is. Time-of-day deliberately omitted — the report
    // is "as of <date>", not a transactional log.
    return new Date().toISOString().slice(0, 10);
  }, []);

  // FY tag read from B1's `reporting_year` input (VSME §12). A
  // metric that's mid-edit or a legacy blob without the field
  // falls back to "the current reporting year" so the subtitle
  // doesn't render `FY 0` or `FY NaN`.
  const reportingYearValue = useAppSelector(
    (s) =>
      s.metrics.byId["general/company-profile"]?.values["reporting_year"],
  );
  const reportingYearLabel =
    typeof reportingYearValue === "number" && Number.isFinite(reportingYearValue)
      ? `FY ${reportingYearValue}`
      : "the current reporting year";

  // Undertaking legal name from B1 — names the report's subject in the
  // document header so the statement isn't anonymous. Empty string on a
  // migrated assessment whose B1 hasn't been filled in yet (or one a
  // user cleared); the header then omits the line rather than printing
  // a broken-looking placeholder.
  const legalNameValue = useAppSelector(
    (s) => s.metrics.byId["general/company-profile"]?.values["legal_name"],
  );
  const companyName =
    typeof legalNameValue === "string" ? legalNameValue.trim() : "";

  const handlePrint = () => {
    if (typeof window === "undefined") return;
    // The browser derives the "Save as PDF" filename from document.title
    // — left alone it saves as the app title ("Sostenibilità.pdf"). Swap
    // in a dated, report-specific name for the duration of the print
    // dialog, matching the JSON export's `sostenibilita-<date>` stem, and
    // restore on `afterprint` (fires whether the user saves or cancels).
    const previousTitle = document.title;
    document.title = `sostenibilita-${generatedAt}`;
    const restore = () => {
      document.title = previousTitle;
      window.removeEventListener("afterprint", restore);
    };
    window.addEventListener("afterprint", restore);
    window.print();
  };

  // The four persisted slices live in distinct selectors so the
  // toolbar re-renders only when one of them actually changes. The
  // export payload is built lazily on click (see `handleExport`), not
  // on every render — pretty-printed JSON of the whole state is
  // cheap-but-not-free at SME scale, and the user clicks rarely.
  const dispatch = useAppDispatch();
  const persistedWindows = useAppSelector((s) => s.windows);
  const persistedDesktopIcons = useAppSelector((s) => s.desktopIcons);
  const persistedEsg = useAppSelector((s) => s.esg);
  const persistedMetrics = useAppSelector((s) => s.metrics);

  // Single floating Win2K-style notification displayed on top of
  // the report (rendered position-fixed so it never reflows the
  // document body). A new notification replaces any current one
  // instead of stacking — the user is interacting with one action
  // at a time, so a stack would just hide the latest result behind
  // older ones.
  const [notification, setNotification] = useState<NotificationPayload | null>(
    null,
  );

  // Hidden file input — clicked programmatically when the user hits
  // the Import button. Kept outside the button so the same input
  // node is reused across imports, which also resets `value` after
  // each pick so re-selecting the same file fires `onChange` again.
  const importFileInputRef = useRef<HTMLInputElement | null>(null);

  function notifySuccess(message: string) {
    setNotification({ kind: "success", title: "Sostenibilità", message });
  }

  function notifyError(message: string) {
    setNotification({ kind: "error", title: "Import error", message });
  }

  const handleExport = async () => {
    // Gather every FileRef referenced by the current metric state
    // (scored + disclosure) so the export embeds the actual bytes
    // alongside the configuration — a consultant importing the
    // file later gets the bilancio PDF + every certificate intact.
    const allRefs: FileRef[] = [];
    for (const config of Object.values(persistedMetrics.byId)) {
      if (config.documents) allRefs.push(...config.documents);
    }
    const attachments = await serializeAttachments(allRefs);
    const json = serializeExportedState(
      {
        windows: persistedWindows,
        desktopIcons: persistedDesktopIcons,
        esg: persistedEsg,
        metrics: persistedMetrics,
      },
      attachments,
    );
    // Blob + object URL + temporary anchor — the canonical
    // "trigger a file download from JS" pattern. `revokeObjectURL`
    // after the click frees the in-memory blob; without it the
    // browser would hold every export's bytes until the page
    // reloads.
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const today = new Date().toISOString().slice(0, 10);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sostenibilita-${today}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    const count = Object.keys(attachments).length;
    notifySuccess(
      count > 0
        ? `Exported sostenibilita-${today}.json (${count} attachment${count === 1 ? "" : "s"} embedded)`
        : `Exported sostenibilita-${today}.json`,
    );
  };

  const handleImportClick = () => {
    importFileInputRef.current?.click();
  };

  const handleImportFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Reset the input *after* reading the file ref, so re-picking
    // the same filename in the next attempt still triggers a change
    // event (browsers suppress `onChange` when value is unchanged).
    e.target.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onerror = () => notifyError("Could not read the selected file.");
    reader.onload = () => {
      const text = typeof reader.result === "string" ? reader.result : "";
      const result = parseExportedState(text);
      if (!result.ok) {
        notifyError(result.error);
        return;
      }
      const proceed = window.confirm(
        "Importing will replace all current sustainability data with the contents of the file. Continue?",
      );
      if (!proceed) return;
      // Write the attachment bytes back to IndexedDB *before*
      // hydrating the Redux state — that way the FileRefs in the
      // imported `documents[]` resolve to real blobs the first
      // time the user clicks Open / Download. `applyAttachments`
      // is best-effort per entry; a broken data URL skips one
      // file without aborting the whole import.
      const attachmentCount = Object.keys(result.attachments).length;
      void (async () => {
        let attachmentsFailed = false;
        if (attachmentCount > 0) {
          try {
            await applyAttachments(result.attachments);
          } catch {
            // Attachments live in IndexedDB (evidence, not configuration).
            // A write failure — private-mode storage, quota — must not
            // abort importing the assessment data itself: hydrate anyway
            // and tell the user the evidence didn't come along.
            attachmentsFailed = true;
          }
        }
        dispatch(hydrate(result.state));
        if (attachmentsFailed) {
          notifyError(
            `Imported ${file.name}, but the attachments could not be restored.`,
          );
        } else {
          notifySuccess(
            attachmentCount > 0
              ? `Imported ${file.name} (${attachmentCount} attachment${attachmentCount === 1 ? "" : "s"} restored)`
              : `Imported ${file.name}`,
          );
        }
      })();
    };
    reader.readAsText(file);
  };

  return (
    <div className="printable-report" style={styles.page}>
      {/* Top-of-page header — the title on the left, the action
          buttons (Print / Export / Import) on the right of the
          same row so the wide horizontal space above the report
          is used productively. The actions carry `no-print` so
          the printed PDF reduces to title + subtitle without the
          toolbar strip. Transient notice / error from an
          export/import sits below in its own no-print row. */}
      <header style={styles.docHeader}>
        <div style={styles.docHeaderText}>
          <h1 style={styles.docTitle}>Sustainability Statement</h1>
          {companyName && <p style={styles.docCompany}>{companyName}</p>}
          <p style={styles.docSubtitle}>
            CSRD-style self-assessment · for {reportingYearLabel} ·
            generated {generatedAt}
          </p>
        </div>
        <div style={styles.docHeaderActions} className="no-print">
          <ToolbarButton styles={styles} onClick={handlePrint}>
            Print / Save as PDF
          </ToolbarButton>
          <ToolbarButton
            styles={styles}
            onClick={handleExport}
            title="Download the full assessment (metrics, weights, narratives, tables) as a JSON file."
          >
            Export JSON
          </ToolbarButton>
          <ToolbarButton
            styles={styles}
            onClick={handleImportClick}
            title="Replace the current assessment with the contents of a previously-exported JSON file."
          >
            Import JSON…
          </ToolbarButton>
          <input
            ref={importFileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleImportFile}
            style={{ display: "none" }}
            aria-hidden
          />
        </div>
      </header>

      {notification && (
        <Win2kNotification
          key={notification.message}
          payload={notification}
          styles={styles}
          onDismiss={() => setNotification(null)}
        />
      )}

      <section style={styles.summary} aria-label="Executive summary">
        <h2 style={styles.h2}>Executive summary</h2>
        <div style={styles.summaryGrid}>
          <div style={styles.summaryOverall}>
            <span style={styles.summaryOverallLabel}>Overall ESG</span>
            {overall.rating !== null ? (
              <span style={styles.summaryOverallValue}>
                {Math.round(overall.rating)} / 100
              </span>
            ) : (
              <span style={styles.summaryOverallEmpty}>—</span>
            )}
          </div>
          <ul style={styles.summaryAreaList}>
            {areaSummaries.map((a) => (
              <li key={a.area} style={styles.summaryAreaItem}>
                <span style={styles.summaryAreaLabel}>{a.area}</span>
                <span style={styles.summaryAreaValue}>
                  {a.rating !== null ? `${Math.round(a.rating)} / 100` : "—"}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {disclosureRows.length > 0 && (
        <section style={styles.areaBlock} aria-label="General information">
          <h2 style={styles.h2}>General information</h2>
          <p style={styles.bodyText}>
            VSME basis-for-preparation, sustainability practices, and
            business-model disclosures. These entries identify the
            undertaking and describe its sustainability governance;
            they are reported alongside the scored topics but are not
            themselves materiality-weighted.
          </p>
          {disclosureRows.map(({ meta, config }) => (
            <DisclosureSection
              key={meta.id}
              metricId={meta.id}
              title={meta.title}
              vsme={meta.vsme}
              config={config}
              styles={styles}
            />
          ))}
        </section>
      )}

      <section style={styles.materialityBlock} aria-label="Materiality assessment">
        <h2 style={styles.h2}>Materiality assessment</h2>
        <p style={styles.bodyText}>
          The user-defined materiality weights from the <em>Strategy</em>{" "}
          page allocate the following share of the overall ESG score
          across the assessed topics. Topics flagged not material in
          their own editor — together with their reason — appear in
          the sub-section below.
        </p>
        <div style={styles.tableScroll}>
          <table style={styles.materialityTable}>
            <thead>
              <tr>
                <th style={styles.thLeft}>Topic</th>
                <th style={styles.thLeft}>ESRS</th>
                <th style={styles.thRight}>Weight</th>
                <th style={styles.thRight}>Share of total</th>
              </tr>
            </thead>
            <tbody>
              {materialRows.map(({ meta, data, weight }) => {
                // `totalMateriality` is the sum of weights of rows that
                // actually produced a rating — same denominator the
                // executive summary uses. A row whose formula didn't
                // evaluate doesn't contribute to the overall score, so
                // its share is "—" rather than a number that would push
                // the column past 100%.
                const share =
                  data.rating === null || totalMateriality === 0
                    ? null
                    : (weight / totalMateriality) * 100;
                return (
                  <tr key={meta.id}>
                    <td style={styles.tdLeft}>{meta.title}</td>
                    <td style={styles.tdLeftMono}>{meta.esrs?.code ?? "—"}</td>
                    <td style={styles.tdRightMono}>{weight}</td>
                    <td style={styles.tdRightMono}>
                      {share === null ? "—" : `${share.toFixed(1)}%`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <h3 style={styles.h3}>Topics not assessed</h3>
        {notAssessedRows.length === 0 ? (
          <p style={styles.bodyText}>
            <em>
              All ESRS topics in scope have been assessed. No topic was
              declared not material.
            </em>
          </p>
        ) : (
          <div style={styles.tableScroll}>
            <table style={styles.notAssessedTable}>
              <tbody>
                {notAssessedRows.map(({ meta, data }) => (
                  <tr key={meta.id}>
                    <td style={styles.tdLeftMono}>{meta.esrs?.code ?? "—"}</td>
                    <td style={styles.tdLeft}>
                      {meta.esrs?.topic ?? meta.title}
                    </td>
                    <td style={styles.tdLeftItalic}>
                      {data.config.notMaterialReason ?? "Not material."}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {SCORED_AREAS.map((area) => {
        const inArea = materialRows.filter((r) => r.meta.area === area);
        if (inArea.length === 0) return null;
        return (
          <section key={area} style={styles.areaBlock}>
            <h2 style={styles.h2}>{area}</h2>
            {inArea.map(({ meta, data, weight }) => (
              <MetricSection
                key={meta.id}
                metricId={meta.id}
                title={meta.title}
                esrs={meta.esrs}
                weight={weight}
                totalMateriality={totalMateriality}
                data={data}
                styles={styles}
              />
            ))}
          </section>
        );
      })}

      {/* Supporting-documents appendix. A printable annex enumerating
          every file attached as evidence to an input — so the printed
          / PDF-exported statement formally lists its supporting
          documents even though the file bytes (held in IndexedDB)
          can't be embedded into a browser print. Rendered only when
          at least one attachment exists. */}
      {attachmentRows.length > 0 && (
        <section style={styles.supportingDocs} aria-label="Supporting documents">
          <h2 style={styles.h2}>Supporting documents</h2>
          <p style={styles.bodyText}>
            Files attached as evidence to the assessment inputs. The
            table enumerates every document; image attachments are
            additionally embedded inline below the table so the
            printed / PDF-exported statement carries the visual
            evidence with it. Non-image formats (PDF, DOCX, ZIP,
            …) cannot be inlined by the browser&apos;s print engine —
            the on-screen report still opens them in a new tab from
            the filename, and the JSON export embeds the bytes for
            round-trip with another instance.
          </p>
          <div style={styles.tableScroll}>
            <table style={styles.materialityTable}>
              <thead>
                <tr>
                  <th style={styles.thLeft}>Topic</th>
                  <th style={styles.thLeft}>Document</th>
                  <th style={styles.thRight}>Size</th>
                </tr>
              </thead>
              <tbody>
                {attachmentRows.map((row) => (
                  <EvidenceTableRow
                    key={row.attachment.id}
                    row={row}
                    styles={styles}
                    onDownload={() =>
                      void downloadAttachment(row.attachment)
                    }
                    onOpen={() => void openAttachment(row.attachment)}
                  />
                ))}
              </tbody>
            </table>
          </div>

          <AttachmentImagePreviews
            rows={attachmentRows}
            styles={styles}
          />
        </section>
      )}

      <footer style={styles.footer}>
        <p style={styles.disclaimer}>
          <strong>Disclaimer.</strong> This document is a stylized
          self-assessment generated for demonstration purposes. It is
          not an audited CSRD sustainability statement and does not
          substitute for the official reporting obligations under
          Directive (EU) 2022/2464 and the European Sustainability
          Reporting Standards. Methodologies, ranges, and weights are
          set by the user; the underlying ratings reflect those choices,
          not an external verification.
        </p>
      </footer>
    </div>
  );
}

function MetricSection({
  metricId,
  title,
  esrs,
  weight,
  totalMateriality,
  data,
  styles,
}: {
  metricId: string;
  title: string;
  esrs: { code: string; topic: string } | undefined;
  weight: number;
  totalMateriality: number;
  data: MetricEvalData;
  styles: ReportStyles;
}) {
  // Mirrors the share rule in the Materiality assessment table: a
  // metric whose rating didn't compute contributes nothing to the
  // overall score, so its effective share is "—" rather than a number
  // that would mislead the reader into thinking the topic still
  // carries weight.
  const share =
    data.rating === null || totalMateriality === 0
      ? null
      : (weight / totalMateriality) * 100;
  // Slicer fallback: when the formula doesn't compile there's no AST
  // to slice, so `scoreFormula` is empty — show the raw source then.
  const scoreFormulaText =
    data.scoreFormula.trim().length > 0
      ? data.scoreFormula
      : data.config.formula;
  return (
    <article style={styles.metricBlock}>
      <header style={styles.metricHeader}>
        <h3 style={styles.metricTitle}>
          {title} <span style={styles.metricCode}>· {esrs?.code ?? "—"}</span>
        </h3>
        <p style={styles.metricSubtitle}>
          {esrs?.topic ?? "—"} · materiality{" "}
          {share === null ? "—" : `${share.toFixed(1)}%`} (raw {weight})
        </p>
      </header>

      <div style={styles.metricRatingRow}>
        <RatingBar rating={data.rating} label={title} styles={styles} />
        {data.rating !== null ? (
          <span style={styles.metricRatingValue}>
            {Math.round(data.rating)} / 100
          </span>
        ) : (
          <span style={styles.metricRatingEmpty}>—</span>
        )}
      </div>

      <p style={styles.metricNarrative}>{narrativeFor(data)}</p>

      {data.config.narrative && data.config.narrative.trim().length > 0 && (
        <>
          <h4 style={styles.h4}>Narrative</h4>
          {/* User-authored PAT narrative — kept under its own heading
              so it reads as deliberate commentary, distinct from the
              auto-generated factual sentence above. `pre-wrap` keeps
              the paragraph breaks the user typed in the editor. */}
          <p
            style={{ ...styles.metricNarrative, whiteSpace: "pre-wrap" }}
          >
            {data.config.narrative}
          </p>
        </>
      )}

      {metricId === "environmental/energy-consumption" && (
        <EnergyVsmeTable values={data.config.values} styles={styles} />
      )}

      <h4 style={styles.h4}>Inputs</h4>
      <dl style={styles.inputsList}>
        {data.config.inputs.map((inp) => (
          <div key={inp.name} style={styles.inputsRow}>
            <dt style={styles.inputsLabel}>
              {inp.label ?? inp.name}{" "}
              <span style={styles.inputsName}>({inp.name})</span>
            </dt>
            <dd style={styles.inputsValue}>
              {formatInputValue(data.config.values[inp.name])}
            </dd>
          </div>
        ))}
      </dl>

      {/* Two backward slices of the user's formula: the statements
          that compute `score`, and — when the metric declares a
          `report = …` line — the statements that compute the
          disclosure figures. A statement feeding both appears in
          both. When there's no `report = …`, the score slice is the
          whole methodology and keeps the plain heading. */}
      <h4 style={styles.h4}>
        Methodology —{" "}
        {data.reportFormula !== null ? "score formula" : "formula"}
      </h4>
      <pre style={styles.formulaBlock}>{scoreFormulaText}</pre>

      {data.reportFormula !== null && (
        <>
          <h4 style={styles.h4}>Methodology — disclosure formula</h4>
          <pre style={styles.formulaBlock}>{data.reportFormula}</pre>
        </>
      )}

      {data.components.length > 0 && (
        <>
          <h4 style={styles.h4}>Components</h4>
          <div style={styles.tableScroll}>
            <table style={styles.componentsTable}>
              <thead>
                <tr>
                  <th style={styles.thLeft}>Component</th>
                  <th style={styles.thLeft}>Direction</th>
                  <th style={styles.thLeft}>Range</th>
                  <th style={styles.thRight}>Raw</th>
                  <th style={styles.thRight}>Normalized</th>
                  <th style={styles.thRight}>Share</th>
                  {/* Contribution = share × normalized / 100, the rating
                      points this component currently delivers to the
                      metric's 0-100 score. Headroom = share × (100 −
                      normalized) / 100, the points still on the table if
                      it reached 100% normalized. The two columns make the
                      weighted-impact picks in the narrative above
                      verifiable per-row at a glance — no mental math
                      against share × normalized. */}
                  <th style={styles.thRight}>Contribution</th>
                  <th style={styles.thRight}>Headroom</th>
                </tr>
              </thead>
              <tbody>
                {data.components.map((c) => {
                  const contribution =
                    c.normalized === null
                      ? null
                      : (c.share * c.normalized) / 100;
                  const headroom =
                    c.normalized === null
                      ? null
                      : (c.share * (100 - c.normalized)) / 100;
                  return (
                    <tr key={c.name}>
                      <td style={styles.tdLeftMono}>{c.name}</td>
                      <td style={styles.tdLeft}>
                        {c.sign === 1 ? "Higher = better" : "Lower = better"}
                      </td>
                      <td style={styles.tdLeftMono}>{formatRange(c.range)}</td>
                      <td style={styles.tdRightMono}>{c.rawDisplay}</td>
                      <td style={styles.tdRightMono}>
                        {c.normalized !== null
                          ? `${Math.round(c.normalized)}%`
                          : "—"}
                      </td>
                      <td style={styles.tdRightMono}>{c.share.toFixed(1)}%</td>
                      <td style={styles.tdRightMono}>
                        {contribution !== null
                          ? `${Math.round(contribution)} pts`
                          : "—"}
                      </td>
                      <td style={styles.tdRightMono}>
                        {headroom !== null ? `${Math.round(headroom)} pts` : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {data.disclosures.length > 0 && (
        <>
          {/* Disclosure figures — variables the user named in
              `report = …`. Quantitative figures the metric discloses
              for the reader (absolute kWh, tCO₂e, headcount), kept
              separate from the Components table because they carry no
              weight and don't feed the score. */}
          <h4 style={styles.h4}>Disclosure figures</h4>
          <dl style={styles.inputsList}>
            {data.disclosures.map((d) => (
              <div key={d.name} style={styles.inputsRow}>
                <dt style={styles.inputsLabel}>
                  {d.label === d.name ? (
                    <span style={styles.inputsName}>{d.name}</span>
                  ) : (
                    <>
                      {d.label}{" "}
                      <span style={styles.inputsName}>({d.name})</span>
                    </>
                  )}
                </dt>
                <dd style={styles.inputsValue}>
                  {formatInputValue(d.value)}
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </article>
  );
}

// One VSME B1/B2/C1 disclosure block — title, VSME code, narrative,
// and the input/value pairs rendered as a simple definition list.
// Unlike `MetricSection` there is no rating, no components table, and
// no formula — these entries identify the undertaking and describe
// sustainability governance rather than measuring performance, so the
// scoring chrome would be misleading.
function DisclosureSection({
  metricId,
  title,
  vsme,
  config,
  styles,
}: {
  metricId: string;
  title: string;
  vsme: { code: string; module: "Basic" | "Comprehensive" } | undefined;
  config: MetricConfig | undefined;
  styles: ReportStyles;
}) {
  if (!config) return null;
  // Structured tables declared in `lib/guided/tables.ts` — filtered
  // by the same `visibleWhen` rule the editor uses (a consolidated-
  // only table doesn't appear in the report of an individual
  // undertaking). Schemas that resolve to zero rows are still
  // rendered with an explicit "None reported" line, so a reader of
  // the printed report sees that the topic was considered rather
  // than silently absent.
  const tableSchemas = getTableSchemas(metricId).filter((schema) =>
    isReportTableVisible(schema, config.values),
  );
  return (
    <article style={styles.metricBlock}>
      <header style={styles.metricHeader}>
        <h3 style={styles.metricTitle}>
          {title}{" "}
          <span style={styles.metricCode}>
            · VSME {vsme?.code ?? "—"}
            {vsme ? ` (${vsme.module})` : ""}
          </span>
        </h3>
      </header>

      {config.narrative && config.narrative.trim().length > 0 && (
        <p style={{ ...styles.metricNarrative, whiteSpace: "pre-wrap" }}>
          {config.narrative}
        </p>
      )}

      <h4 style={styles.h4}>Disclosures</h4>
      <dl style={styles.inputsList}>
        {config.inputs.map((inp) => (
          <div key={inp.name} style={styles.inputsRow}>
            <dt style={styles.inputsLabel}>
              {inp.label ?? inp.name}{" "}
              <span style={styles.inputsName}>({inp.name})</span>
            </dt>
            <dd style={styles.inputsValue}>
              {formatInputValue(config.values[inp.name])}
            </dd>
          </div>
        ))}
      </dl>

      {tableSchemas.map((schema) => (
        <DisclosureTable
          key={schema.name}
          schema={schema}
          rows={config.tables?.[schema.name] ?? []}
          styles={styles}
        />
      ))}
    </article>
  );
}

// Mirror of the editor's `isTableVisible`, kept local so the report
// doesn't depend on the editor module. Same rule: boolean drives
// directly, non-zero number is "on", non-empty string is "on".
function isReportTableVisible(
  schema: TableSchema,
  values: Record<string, Value>,
): boolean {
  if (!schema.visibleWhen) return true;
  const v = values[schema.visibleWhen];
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return v !== 0;
  if (typeof v === "string") return v.length > 0;
  return false;
}

// One row of the Supporting documents annex — pairs a `FileRef`
// (filename + size + IndexedDB id) with the title of the metric
// that owns it. Used by both the table renderer in the main
// component and the inline image-preview block below.
type AttachmentRow = {
  metricTitle: string;
  attachment: FileRef;
};

// Payload for the floating Win2K notification — `kind` drives the
// icon glyph and tint, `title` is the title-bar label, `message`
// is the body sentence (typically "Exported foo.json" or an error
// from `parseExportedState`).
type NotificationPayload = {
  kind: "success" | "error";
  title: string;
  message: string;
};

// Auto-dismiss durations — success notifications go fast (the user
// already knows what they did), errors linger so a user who looked
// away still has time to read them when they come back.
const NOTIFICATION_DURATION_MS = { success: 4000, error: 8000 };

// Floating Win2K-styled notification dialog. Position-fixed in the
// bottom-right corner so it never reflows the report body; closes
// on the title-bar ×, on OK, or after the per-kind timeout.
//
// The component is keyed by `payload.message` at the call site so a
// second notification (replacing a still-visible first) remounts
// the dialog and restarts the auto-dismiss timer cleanly, without
// per-render `clearTimeout` gymnastics.
// Toolbar action button — wraps the three Print / Export / Import
// buttons in the document header. `useButtonState` drives hover /
// focus / pressed feedback the same way every other Win2K button
// in the app reacts; centralizing the wiring in one component
// means each callsite is a single JSX element rather than a
// six-line button with state plumbing.
function ToolbarButton({
  styles,
  onClick,
  title,
  children,
}: {
  styles: ReportStyles;
  onClick: () => void;
  title?: string;
  children: React.ReactNode;
}) {
  const state = useButtonState();
  return (
    <button
      type="button"
      {...state.handlers}
      onClick={onClick}
      title={title}
      style={{
        ...styles.printButton,
        ...(state.state.hover ? styles.printButtonHover : null),
        ...(state.state.focused ? styles.printButtonFocus : null),
        ...(state.state.pressed ? styles.printButtonPressed : null),
      }}
    >
      {children}
    </button>
  );
}

// One row of the Supporting documents annex — pairs the download
// icon button + filename link. Both buttons need hover / focus
// state, so the row is extracted from the parent's `.map` to keep
// the `useButtonState` hooks at the top level of their own
// function. Visual layout is identical to the previous inline
// version: download icon on the left of the cell (fixed offset
// from the table column), filename link to its right.
function EvidenceTableRow({
  row,
  styles,
  onDownload,
  onOpen,
}: {
  row: AttachmentRow;
  styles: ReportStyles;
  onDownload: () => void;
  onOpen: () => void;
}) {
  const download = useButtonState();
  const link = useButtonState();
  return (
    <tr>
      <td style={styles.tdLeft}>{row.metricTitle}</td>
      <td style={styles.tdLeftMono}>
        <div style={styles.evidenceCell}>
          <button
            type="button"
            {...download.handlers}
            onClick={onDownload}
            style={{
              ...styles.evidenceDownload,
              ...(download.state.hover
                ? styles.evidenceDownloadHover
                : null),
              ...(download.state.focused
                ? styles.evidenceDownloadFocus
                : null),
              ...(download.state.pressed
                ? styles.evidenceDownloadPressed
                : null),
            }}
            aria-label={`Download ${row.attachment.name}`}
            title={`Download ${row.attachment.name}`}
            className="no-print"
          >
            <DownloadIcon />
          </button>
          <button
            type="button"
            {...link.handlers}
            onClick={onOpen}
            style={{
              ...styles.evidenceLink,
              ...(link.state.hover ? styles.evidenceLinkHover : null),
              ...(link.state.focused ? styles.evidenceLinkFocus : null),
            }}
            title={`Open ${row.attachment.name}`}
          >
            {row.attachment.name}
          </button>
        </div>
      </td>
      <td style={styles.tdRightMono}>
        {formatBytes(row.attachment.size)}
      </td>
    </tr>
  );
}

// Inline image previews embedded under the Supporting documents
// table. Resolves each image attachment's blob from IndexedDB on
// mount, creates an object URL, and renders it as `<img>` so the
// browser's print engine picks it up alongside the document text
// (an `<img src="...">` with `print-color-adjust: exact` does print,
// unlike a CSS background-image). Non-image attachments — PDFs,
// DOCX, ZIP — can't be inlined: browsers don't render their bytes
// in an HTML document, and `window.print()` can't paginate across
// an external file. Those are referenced by name + size in the
// table above; the user round-trips them via the JSON export
// instead.
//
// Object URLs are created on mount and revoked on unmount so they
// don't leak in long sessions. The `useEffect` deps are the
// attachment ids only (stable identity); the row metadata
// (title, name) is re-derived from `rows` at render time.
function AttachmentImagePreviews({
  rows,
  styles,
}: {
  rows: AttachmentRow[];
  styles: ReportStyles;
}) {
  // Only image rows participate — checked by MIME prefix because
  // FileRef.type carries whatever the browser reported on upload
  // (`image/png`, `image/jpeg`, `image/svg+xml`, …).
  const imageRows = useMemo(
    () => rows.filter((r) => r.attachment.type.startsWith("image/")),
    [rows],
  );
  const [urls, setUrls] = useState<Record<string, string>>({});
  const imageIds = useMemo(
    () => imageRows.map((r) => r.attachment.id).join(","),
    [imageRows],
  );

  useEffect(() => {
    let cancelled = false;
    const created: string[] = [];
    async function load() {
      const next: Record<string, string> = {};
      for (const row of imageRows) {
        const blob = await getAttachment(row.attachment.id);
        if (cancelled || !blob) continue;
        const url = URL.createObjectURL(blob);
        created.push(url);
        next[row.attachment.id] = url;
      }
      if (!cancelled) setUrls(next);
    }
    void load();
    return () => {
      cancelled = true;
      for (const u of created) URL.revokeObjectURL(u);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageIds]);

  if (imageRows.length === 0) return null;
  return (
    <div style={styles.attachmentPreviews}>
      {imageRows.map((row) => {
        const url = urls[row.attachment.id];
        if (!url) return null;
        return (
          <figure key={row.attachment.id} style={styles.attachmentPreview}>
            <img
              src={url}
              alt={row.attachment.name}
              style={styles.attachmentPreviewImg}
            />
            <figcaption style={styles.attachmentPreviewCaption}>
              {row.metricTitle} · {row.attachment.name}
            </figcaption>
          </figure>
        );
      })}
    </div>
  );
}

function Win2kNotification({
  payload,
  styles,
  onDismiss,
}: {
  payload: NotificationPayload;
  styles: ReportStyles;
  onDismiss: () => void;
}) {
  useEffect(() => {
    const t = window.setTimeout(
      onDismiss,
      NOTIFICATION_DURATION_MS[payload.kind],
    );
    return () => window.clearTimeout(t);
  }, [payload.kind, onDismiss]);

  const iconStyle = {
    ...styles.notificationIcon,
    ...(payload.kind === "success"
      ? styles.notificationIconSuccess
      : styles.notificationIconError),
  };
  // Unicode glyphs — heavy check mark for success, warning sign
  // for error. Chosen because both render with consistent metrics
  // across Tahoma / Geist / fallback fonts; the canonical Win2K
  // raster icons (info bubble / exclamation triangle) don't exist
  // as Unicode codepoints so we use the closest text equivalents.
  const glyph = payload.kind === "success" ? "✓" : "⚠";

  return (
    <div
      style={styles.notificationRoot}
      role={payload.kind === "error" ? "alert" : "status"}
      aria-live="polite"
      className="no-print"
    >
      <div style={styles.notificationTitleBar}>
        <span style={styles.notificationTitleText}>{payload.title}</span>
        <NotificationCloseButton onClick={onDismiss} styles={styles} />
      </div>
      <div style={styles.notificationBody}>
        <div style={styles.notificationContent}>
          <span style={iconStyle} aria-hidden>
            {glyph}
          </span>
          <p style={styles.notificationMessage}>{payload.message}</p>
        </div>
        <div style={styles.notificationActions}>
          <NotificationOkButton onClick={onDismiss} styles={styles} />
        </div>
      </div>
    </div>
  );
}

function NotificationCloseButton({
  onClick,
  styles,
}: {
  onClick: () => void;
  styles: ReportStyles;
}) {
  const state = useButtonState();
  return (
    <button
      type="button"
      {...state.handlers}
      onClick={onClick}
      aria-label="Close"
      style={{
        ...styles.notificationCloseButton,
        ...(state.state.pressed ? styles.notificationCloseButtonPressed : null),
      }}
    >
      ×
    </button>
  );
}

function NotificationOkButton({
  onClick,
  styles,
}: {
  onClick: () => void;
  styles: ReportStyles;
}) {
  const state = useButtonState();
  // Auto-focus on mount so Enter / Space dismisses — matches Win2K
  // MessageBox behaviour where the default button is pre-focused.
  const ref = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return (
    <button
      type="button"
      ref={ref}
      {...state.handlers}
      onClick={onClick}
      style={{
        ...styles.notificationOkButton,
        ...(state.state.focused ? styles.notificationOkButtonFocus : null),
        ...(state.state.pressed ? styles.notificationOkButtonPressed : null),
      }}
    >
      OK
    </button>
  );
}

// VSME §29 energy table — Electricity × Fuels by Renewable ×
// Non-renewable, with row, column and grand totals, in MWh.
//
// The standard mandates this exact presentation in MWh (§29 of the
// VSME standard, page 9: "the undertaking shall disclose its total
// energy consumption in MWh, with a breakdown as per the table
// below"). User inputs are in kWh (utility-bill native unit); the
// ÷1000 conversion happens here at render time.
//
// Rendered as a generic HTML <table> driven by the cell values
// pulled from `MetricConfig.values`. Special-cased to the energy
// metric for now — a future second per-metric table (e.g. a Scope 3
// categories table on CO₂ Emissions) would warrant a small
// abstraction, but doing it for a single consumer would be
// premature.
function EnergyVsmeTable({
  values,
  styles,
}: {
  values: Record<string, Value>;
  styles: ReportStyles;
}) {
  const electricityRenewable = numberOf(values.electricity_renewable_kwh);
  const electricityNonRenewable = numberOf(values.electricity_non_renewable_kwh);
  const fuelsRenewable = numberOf(values.fuels_renewable_kwh);
  const fuelsNonRenewable = numberOf(values.fuels_non_renewable_kwh);
  const electricityTotal = electricityRenewable + electricityNonRenewable;
  const fuelsTotal = fuelsRenewable + fuelsNonRenewable;
  const renewableTotal = electricityRenewable + fuelsRenewable;
  const nonRenewableTotal = electricityNonRenewable + fuelsNonRenewable;
  const grandTotal = electricityTotal + fuelsTotal;
  return (
    <>
      <h4 style={styles.h4}>VSME §29 — Energy consumption (MWh)</h4>
      <table style={styles.disclosureTable}>
        <thead>
          <tr>
            <th style={styles.disclosureTableHead} />
            <th style={styles.disclosureTableHeadNumeric}>Renewable</th>
            <th style={styles.disclosureTableHeadNumeric}>Non-renewable</th>
            <th style={styles.disclosureTableHeadNumeric}>Total</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td style={styles.disclosureTableCell}>
              Electricity (as reflected in utility billings)
            </td>
            <td style={styles.disclosureTableCellNumeric}>
              {formatMwh(electricityRenewable)}
            </td>
            <td style={styles.disclosureTableCellNumeric}>
              {formatMwh(electricityNonRenewable)}
            </td>
            <td style={styles.disclosureTableCellNumericBold}>
              {formatMwh(electricityTotal)}
            </td>
          </tr>
          <tr>
            <td style={styles.disclosureTableCell}>Fuels</td>
            <td style={styles.disclosureTableCellNumeric}>
              {formatMwh(fuelsRenewable)}
            </td>
            <td style={styles.disclosureTableCellNumeric}>
              {formatMwh(fuelsNonRenewable)}
            </td>
            <td style={styles.disclosureTableCellNumericBold}>
              {formatMwh(fuelsTotal)}
            </td>
          </tr>
          <tr>
            <td style={styles.disclosureTableCellBold}>Total</td>
            <td style={styles.disclosureTableCellNumericBold}>
              {formatMwh(renewableTotal)}
            </td>
            <td style={styles.disclosureTableCellNumericBold}>
              {formatMwh(nonRenewableTotal)}
            </td>
            <td style={styles.disclosureTableCellNumericBold}>
              {formatMwh(grandTotal)}
            </td>
          </tr>
        </tbody>
      </table>
    </>
  );
}

// Defensive read of a numeric input from the values map. Falls back
// to 0 for missing / non-numeric / non-finite entries so the table
// always renders something — a half-filled metric shouldn't crash
// the whole report.
function numberOf(v: Value | undefined): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

// kWh → MWh with one decimal of precision. Trailing-zero strip
// keeps integer-valued cells crisp (e.g. "150" rather than "150.0")
// while preserving sub-MWh resolution for users who report fractional
// values (a small-office SME may consume 0.6 MWh in fuels).
function formatMwh(kwh: number): string {
  const mwh = kwh / 1000;
  if (Number.isInteger(mwh)) return mwh.toLocaleString("en-US");
  return mwh.toFixed(1).replace(/\.0$/, "");
}

// Read-only HTML table for a B1-style structured disclosure. Each
// column header is the column's `label` (or `name`), each row a
// `<tr>` of pre-formatted cell values. Empty tables degrade to a
// single "None reported" cell so the heading still surfaces in the
// printed report — assurance-relevant readers want to see that a
// topic was considered, not that an unused field was hidden.
function DisclosureTable({
  schema,
  rows,
  styles,
}: {
  schema: TableSchema;
  rows: Record<string, Value>[];
  styles: ReportStyles;
}) {
  return (
    <>
      <h4 style={styles.h4}>{schema.title}</h4>
      <table style={styles.disclosureTable}>
        <thead>
          <tr>
            {schema.columns.map((col) => (
              <th key={col.name} style={styles.disclosureTableHead}>
                {col.label ?? col.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td
                colSpan={schema.columns.length}
                style={styles.disclosureTableEmpty}
              >
                None reported.
              </td>
            </tr>
          ) : (
            rows.map((row, i) => (
              <tr key={i}>
                {schema.columns.map((col) => (
                  <td key={col.name} style={styles.disclosureTableCell}>
                    {formatInputValue(row[col.name])}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </>
  );
}

// Same banded fill as `RatingEsg.tsx` — keeps the visual encoding
// consistent across the two read-only views so the user transfers
// the colour vocabulary without re-learning.
//
// The fill is rendered as an SVG `<rect>` rather than a div with a
// background colour so it prints as content (like text) regardless
// of the browser's "Background graphics" / ink-saving toggle in the
// print dialog. Background-paint surfaces are stripped by default
// in Chromium / Edge unless the user enables "Background graphics"
// AND the page declares `print-color-adjust: exact` — and even then,
// the user's manual toggle wins. SVG fills bypass that machinery
// entirely. The wrapper div still carries the sunken bevel via
// box-shadow; that's purely decorative, so losing it in ink-saving
// mode is acceptable.
function RatingBar({
  rating,
  label,
  styles,
}: {
  rating: number | null;
  // Used as the meter's accessible name (`aria-label`). Required by
  // WCAG / axe — `role="meter"` without a label is treated as
  // unidentified by screen readers ("meter, 42 of 100" with no idea
  // *what* is being measured). Pass the metric title from the
  // parent so the assistive tech reads "Energy Consumption rating,
  // 42 of 100".
  label: string;
  styles: ReportStyles;
}) {
  if (rating === null) {
    return (
      <div style={styles.bar} aria-hidden>
        <svg
          width="100%"
          height="100%"
          preserveAspectRatio="none"
          style={{ display: "block" }}
        >
          <rect
            x="0"
            y="0"
            width="100%"
            height="100%"
            fill={COLORS.gray500}
            fillOpacity="0.2"
          />
        </svg>
      </div>
    );
  }
  const fillColor =
    rating < 40
      ? COLORS.syntaxScore
      : rating < 70
        ? COLORS.syntaxString
        : COLORS.syntaxNumber;
  return (
    <div
      style={styles.bar}
      role="meter"
      aria-label={`${label} rating`}
      aria-valuenow={Math.round(rating)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <svg
        width="100%"
        height="100%"
        preserveAspectRatio="none"
        style={{ display: "block" }}
      >
        <rect x="0" y="0" width={`${rating}%`} height="100%" fill={fillColor} />
      </svg>
    </div>
  );
}
