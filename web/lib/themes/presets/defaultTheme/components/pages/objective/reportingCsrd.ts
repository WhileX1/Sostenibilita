import type { CSSProperties } from "react";
import {
  BEVEL_DARK,
  BEVEL_HILITE,
  BEVEL_LIGHT,
  BEVEL_SHADOW,
  FONT_SANS,
  SURFACE_PRIMARY,
  SURFACE_WINDOW,
  SYNTAX_INPUT,
  SYNTAX_SCORE,
  TEXT_ON_PRIMARY,
  TEXT_ON_TITLE_BAR_ACTIVE,
  TITLE_BAR_ACTIVE,
} from "../../../constants";
import { COLORS } from "../../../../../tokens";

// Reporting CSRD page — read-only "document" view that consumes
// every other slice (metrics, esg materiality) and lays the result
// out as a CSRD-flavoured sustainability statement.
//
// Visual register: still inside the Win2K window shell (consistency
// with the rest of the app), but the body of the document is
// deliberately quieter than the editor pages — fewer bevels, more
// whitespace, body text closer to "paper" than to "control panel".
// The aim is for the user to read it as a *report*, not as a form.
//
// `printable-report` and `no-print` classes are toggled in the
// `@media print` block in `globals.css` so the user can save the
// window as PDF and get just the document, without taskbar / window
// chrome.

const SECTION_TITLE_COLOR = COLORS.gray700;

export const reportingCsrd = {
  page: {
    fontFamily: FONT_SANS,
    color: TEXT_ON_PRIMARY,
    fontSize: "13px",
    display: "flex",
    flexDirection: "column",
    gap: "16px",
    minHeight: "100%",
    padding: "4px 8px",
  } as CSSProperties,

  // Document header — the only place where we use a typographic
  // tone closer to a printed cover page than to OS chrome. Bordered
  // bottom rule mimics report-cover convention.
  //
  // Flex row so the title text sits on the left and the
  // (no-print) action buttons sit on the right, sharing the
  // horizontal strip rather than stacking — the title is short and
  // the wide page leaves a lot of unused space to its right. The
  // border-bottom still spans the full width because it lives on
  // the row container itself.
  docHeader: {
    display: "flex",
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
    gap: "16px",
    flexWrap: "wrap",
    paddingBottom: "10px",
    borderBottom: `2px solid ${TEXT_ON_PRIMARY}`,
  } as CSSProperties,

  // Title + subtitle stacked on the left of the docHeader.
  docHeaderText: {
    display: "flex",
    flexDirection: "column",
    gap: "4px",
    minWidth: 0,
  } as CSSProperties,

  // Action-button cluster on the right of the docHeader. Bottom-
  // aligned with the subtitle line so the row reads as a single
  // baseline; spacing between buttons is roomy enough that the
  // three actions read as distinct choices rather than a
  // segmented control.
  docHeaderActions: {
    display: "flex",
    flexDirection: "row",
    gap: "10px",
    flexWrap: "wrap",
    justifyContent: "flex-end",
    flexShrink: 0,
  } as CSSProperties,

  docTitle: {
    margin: 0,
    fontSize: "22px",
    fontWeight: 700,
    letterSpacing: "0.01em",
  } as CSSProperties,

  // Undertaking legal name — names the report's subject between the
  // document title and the FY/date subtitle. Heavier than the subtitle
  // so the reader sees *whose* statement this is at a glance.
  docCompany: {
    margin: 0,
    fontSize: "15px",
    fontWeight: 600,
  } as CSSProperties,

  docSubtitle: {
    margin: 0,
    fontSize: "12px",
    color: COLORS.gray700,
    fontStyle: "italic",
  } as CSSProperties,

  // Section heading — used for "Executive summary", "Materiality
  // assessment", and the three area headings.
  //
  // `breakAfter: "avoid"` keeps the heading on the same printed page
  // as the content that follows it. Without this, when "Environmental"
  // lands near the bottom of a page the area's first metric block
  // gets pushed to the next page, leaving the heading orphaned at
  // the bottom of the previous page — the classic print regression.
  h2: {
    margin: "0 0 8px 0",
    fontSize: "15px",
    fontWeight: 700,
    textTransform: "uppercase",
    letterSpacing: "0.05em",
    color: SECTION_TITLE_COLOR,
    borderBottom: `1px solid ${BEVEL_SHADOW}`,
    paddingBottom: "2px",
    breakAfter: "avoid",
  } as CSSProperties,

  // Sub-heading inside materiality section — for the "not assessed"
  // sub-list. Smaller than h2, no underline. Same break-after rule:
  // a "Topics not assessed" heading should never sit alone at the
  // bottom of a page, divorced from its table.
  h3: {
    margin: "10px 0 4px 0",
    fontSize: "12px",
    fontWeight: 700,
    textTransform: "uppercase",
    letterSpacing: "0.05em",
    color: SECTION_TITLE_COLOR,
    breakAfter: "avoid",
  } as CSSProperties,

  // Tertiary heading inside a metric block — Inputs / Methodology /
  // Components labels. The metric block itself uses `breakInside:
  // avoid` so the whole block tends to stay together; the
  // `breakAfter: avoid` here is belt-and-braces for the rare case
  // where a metric is too tall to fit on a single page and the
  // engine has to split it anyway — at least the inner heading
  // doesn't get separated from its body.
  h4: {
    margin: "10px 0 4px 0",
    fontSize: "11px",
    fontWeight: 700,
    textTransform: "uppercase",
    letterSpacing: "0.04em",
    color: SECTION_TITLE_COLOR,
    breakAfter: "avoid",
  } as CSSProperties,

  bodyText: {
    margin: "0 0 8px 0",
    lineHeight: 1.5,
  } as CSSProperties,

  // Executive summary — overall ESG score on the left, area
  // sub-scores on the right. Sunken bevel surface like the formula
  // editor's wrapper, so it reads as "data display" rather than
  // input.
  summary: {
    display: "flex",
    flexDirection: "column",
    gap: "6px",
  } as CSSProperties,

  // Two side-by-side blocks at wide widths — Overall ESG on the
  // left, the per-area list on the right — but wrap to a single
  // stack when the window is too narrow to hold both. Grid with
  // `minmax(180px, 1fr) minmax(220px, 1fr)` (the prior layout) was
  // a 400-px floor: under that the second column got pushed out of
  // the page, with no graceful fallback. Flex-wrap with `flex: 1 1
  // <basis>` on each child gives the same paired layout when there
  // is room and a clean vertical stack when there isn't, without
  // ever overflowing the section.
  summaryGrid: {
    background: SURFACE_WINDOW,
    boxShadow: `inset 1px 1px 0 ${BEVEL_SHADOW}, inset 2px 2px 0 ${BEVEL_DARK}, inset -1px -1px 0 ${BEVEL_LIGHT}, inset -2px -2px 0 ${BEVEL_HILITE}`,
    padding: "12px 16px",
    display: "flex",
    flexWrap: "wrap",
    gap: "20px",
    alignItems: "center",
  } as CSSProperties,

  summaryOverall: {
    display: "flex",
    flexDirection: "column",
    gap: "2px",
    flex: "1 1 180px",
    minWidth: 0,
  } as CSSProperties,

  summaryOverallLabel: {
    fontSize: "11px",
    fontWeight: 700,
    textTransform: "uppercase",
    letterSpacing: "0.05em",
    color: COLORS.gray700,
  } as CSSProperties,

  summaryOverallValue: {
    fontFamily: "Consolas, 'Courier New', monospace",
    fontSize: "32px",
    fontWeight: 700,
    fontVariantNumeric: "tabular-nums",
    color: SYNTAX_SCORE,
    lineHeight: 1,
  } as CSSProperties,

  summaryOverallEmpty: {
    fontFamily: "Consolas, 'Courier New', monospace",
    fontSize: "22px",
    color: COLORS.gray700,
    fontStyle: "italic",
  } as CSSProperties,

  summaryAreaList: {
    listStyle: "none",
    margin: 0,
    padding: 0,
    display: "flex",
    flexDirection: "column",
    gap: "4px",
    flex: "1 1 220px",
    minWidth: 0,
  } as CSSProperties,

  summaryAreaItem: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "baseline",
    gap: "16px",
    borderBottom: `1px dotted ${BEVEL_SHADOW}`,
    paddingBottom: "2px",
  } as CSSProperties,

  summaryAreaLabel: {
    fontWeight: 700,
  } as CSSProperties,

  summaryAreaValue: {
    fontFamily: "Consolas, 'Courier New', monospace",
    fontVariantNumeric: "tabular-nums",
    fontWeight: 700,
    color: SYNTAX_SCORE,
  } as CSSProperties,

  // Materiality assessment block — the bridge between Strategy's
  // sliders and the topical sections below. Includes the "topics
  // not assessed" sub-table for honest disclosure of what the report
  // does NOT cover.
  //
  // `breakInside: avoid` keeps the whole block on one printed page
  // when there's room — splitting the materiality table across a
  // page break leaves a few orphan rows of share-percentages on
  // page N+1 with no header context, which is the classic
  // "what does this column even mean" print regression. If the
  // block is genuinely taller than a page (15+ metrics, large
  // not-assessed list), the browser still falls back to splitting;
  // the property is "avoid", not "force on one page".
  materialityBlock: {
    display: "flex",
    flexDirection: "column",
    gap: "4px",
    breakInside: "avoid",
  } as CSSProperties,

  materialityTable: {
    width: "100%",
    borderCollapse: "collapse",
    fontSize: "12px",
  } as CSSProperties,

  notAssessedTable: {
    width: "100%",
    borderCollapse: "collapse",
    fontSize: "12px",
  } as CSSProperties,

  // Per-area block — wraps the 3-4 metric sections. Spacing is
  // calibrated for both screen reading and print output.
  areaBlock: {
    display: "flex",
    flexDirection: "column",
    gap: "12px",
  } as CSSProperties,

  // Per-metric block — the heart of the document. One per scored
  // metric, contains: ESRS title, materiality + rating, narrative,
  // inputs, formula, components.
  //
  // `pageBreakInside` (legacy) and `breakInside` (modern): keep
  // the metric on one printed page when possible — it's a unit of
  // reading and splitting it across pages confuses the eye.
  metricBlock: {
    border: `1px solid ${BEVEL_SHADOW}`,
    background: SURFACE_PRIMARY,
    padding: "10px 14px 12px",
    breakInside: "avoid",
  } as CSSProperties,

  metricHeader: {
    display: "flex",
    flexDirection: "column",
    gap: "1px",
    marginBottom: "6px",
    // The metric block as a whole has `breakInside: avoid`, but if a
    // particular metric is too tall to fit on one page the engine
    // *will* split it. Keep at least the title+subtitle together
    // with whatever follows so a metric never gets split between
    // its name and its rating row.
    breakAfter: "avoid",
    breakInside: "avoid",
  } as CSSProperties,

  metricTitle: {
    margin: 0,
    fontSize: "14px",
    fontWeight: 700,
  } as CSSProperties,

  metricCode: {
    fontFamily: "Consolas, 'Courier New', monospace",
    fontSize: "12px",
    fontWeight: 400,
    color: COLORS.gray700,
  } as CSSProperties,

  metricSubtitle: {
    margin: 0,
    fontSize: "11px",
    color: COLORS.gray700,
    fontStyle: "italic",
  } as CSSProperties,

  // Rating row — bar + numeric value. Horizontal layout so the bar
  // reads as a "thermometer" with the number as its label.
  metricRatingRow: {
    display: "grid",
    gridTemplateColumns: "1fr 80px",
    alignItems: "center",
    gap: "10px",
    margin: "6px 0",
  } as CSSProperties,

  metricRatingValue: {
    fontFamily: "Consolas, 'Courier New', monospace",
    fontSize: "14px",
    fontWeight: 700,
    fontVariantNumeric: "tabular-nums",
    color: SYNTAX_SCORE,
    textAlign: "right",
  } as CSSProperties,

  metricRatingEmpty: {
    fontFamily: "Consolas, 'Courier New', monospace",
    color: COLORS.gray700,
    fontStyle: "italic",
    textAlign: "right",
  } as CSSProperties,

  metricNarrative: {
    margin: "4px 0 6px 0",
    lineHeight: 1.5,
    fontSize: "12px",
  } as CSSProperties,

  // Inputs as a definition list, paper-style: label + name on the
  // left, value on the right, dotted leader line between them so the
  // eye tracks across the row.
  inputsList: {
    margin: 0,
    fontSize: "12px",
    display: "flex",
    flexDirection: "column",
    gap: "1px",
  } as CSSProperties,

  inputsRow: {
    display: "grid",
    gridTemplateColumns: "1fr auto",
    alignItems: "baseline",
    gap: "8px",
    borderBottom: `1px dotted ${BEVEL_SHADOW}`,
    padding: "1px 0",
  } as CSSProperties,

  inputsLabel: {
    margin: 0,
  } as CSSProperties,

  inputsName: {
    fontFamily: "Consolas, 'Courier New', monospace",
    fontSize: "11px",
    color: COLORS.gray700,
  } as CSSProperties,

  // Supporting documents section — the appendix at the end of the
  // statement. Reuses `areaBlock` rhythm but adds two print hints:
  // `breakInside: avoid` keeps the table + the image previews
  // together on one page when there's room (the same defence used
  // by the materiality block); when the section is genuinely
  // taller than a page the browser still falls back to splitting,
  // and the per-figure `breakInside` below keeps individual image
  // previews intact.
  supportingDocs: {
    display: "flex",
    flexDirection: "column",
    gap: "10px",
    breakInside: "avoid",
  } as CSSProperties,

  // Cell wrapper for the Document column — a horizontal flex with
  // the download icon button on the left and the filename link on
  // the right. Putting the icon at a fixed left offset (rather
  // than after the filename) means the icons align vertically
  // across rows regardless of how long each filename is.
  evidenceCell: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
  } as CSSProperties,

  // Download icon button next to the filename — same 20×20 Win2K
  // mini-button shape as the DocumentDropZone's row controls
  // (`rowDownload`), kept here as a local copy so the report
  // doesn't need to import a style from another slice. The
  // `no-print` class on the element itself hides the button when
  // the report is printed (the filename row in the table is
  // enough for the printed copy).
  evidenceDownload: {
    appearance: "none",
    background: SURFACE_PRIMARY,
    border: `1px solid ${BEVEL_DARK}`,
    color: COLORS.gray700,
    cursor: "pointer",
    fontFamily: "inherit",
    // Longhand padding so the pressed-state override (`paddingTop:
    // 1px` / `paddingLeft: 1px`) doesn't trigger React's
    // "removing a style property during rerender" warning, which
    // fires when shorthand and longhand toggle across renders.
    paddingTop: 0,
    paddingRight: 0,
    paddingBottom: 0,
    paddingLeft: 0,
    width: "20px",
    height: "20px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    outline: "none",
  } as CSSProperties,

  // Hover / focus / pressed for the evidence-download button —
  // identical to `rowDownload*` in the dropzone slice (same
  // physical button shape across the editor and the report), so
  // the two appear as the same control to the user.
  evidenceDownloadHover: {
    background: BEVEL_HILITE,
  } as CSSProperties,

  evidenceDownloadFocus: {
    outline: `1px dotted ${TEXT_ON_PRIMARY}`,
    outlineOffset: "-3px",
  } as CSSProperties,

  evidenceDownloadPressed: {
    background: BEVEL_HILITE,
    boxShadow: `inset 1px 1px 0 ${BEVEL_SHADOW}, inset -1px -1px 0 ${BEVEL_LIGHT}`,
    paddingTop: "1px",
    paddingLeft: "1px",
  } as CSSProperties,

  // The attached filename — a link-style button. Click opens the
  // blob in a new tab via `openAttachment`: the browser renders
  // PDFs / images inline and falls back to a download for types
  // it doesn't know how to display. Azure + underline so it reads
  // as a link; in print it degrades gracefully to underlined mono
  // text.
  evidenceLink: {
    appearance: "none",
    background: "transparent",
    border: "none",
    padding: 0,
    margin: 0,
    cursor: "pointer",
    fontFamily: "Consolas, 'Courier New', monospace",
    fontSize: "11px",
    color: SYNTAX_INPUT,
    textDecoration: "underline",
    outline: "none",
  } as CSSProperties,

  // Hover / focus for the evidence filename link — colour shifts
  // to the deeper score-red on hover (high enough contrast with
  // the report's beige page background, validated as part of the
  // syntax palette) so the link reacts to the pointer. Focus
  // draws a dotted ring around the text rather than altering
  // colour, so keyboard users see a stable focus indicator that
  // doesn't conflict with the hover treatment.
  evidenceLinkHover: {
    color: SYNTAX_SCORE,
  } as CSSProperties,

  evidenceLinkFocus: {
    outline: `1px dotted ${TEXT_ON_PRIMARY}`,
    outlineOffset: "1px",
  } as CSSProperties,

  inputsValue: {
    margin: 0,
    fontFamily: "Consolas, 'Courier New', monospace",
    fontVariantNumeric: "tabular-nums",
    fontWeight: 700,
    textAlign: "right",
  } as CSSProperties,

  // Structured table inside a disclosure block (B1 sites,
  // subsidiaries, certifications). Less ornate than the
  // componentsTable: this is a *content* table, not a *calculation*
  // table — readers expect prose-style rows, not the dense
  // technical grid. Thin bottom-border between rows, left-aligned
  // headers, monospace cell content for tabular alignment of
  // coordinates / dates / counts.
  disclosureTable: {
    width: "100%",
    borderCollapse: "collapse",
    fontSize: "12px",
    marginBottom: "8px",
  } as CSSProperties,

  disclosureTableHead: {
    textAlign: "left",
    fontWeight: 700,
    fontSize: "11px",
    textTransform: "uppercase",
    letterSpacing: "0.04em",
    color: SECTION_TITLE_COLOR,
    padding: "3px 6px",
    borderBottom: `1px solid ${BEVEL_SHADOW}`,
    whiteSpace: "nowrap",
  } as CSSProperties,

  // Numeric variant of the disclosure-table column header — right-
  // aligned and not wrapped. Used by the VSME §29 energy table where
  // "Renewable / Non-renewable / Total" sit above MWh figures.
  disclosureTableHeadNumeric: {
    textAlign: "right",
    fontWeight: 700,
    fontSize: "11px",
    textTransform: "uppercase",
    letterSpacing: "0.04em",
    color: SECTION_TITLE_COLOR,
    padding: "3px 6px",
    borderBottom: `1px solid ${BEVEL_SHADOW}`,
    whiteSpace: "nowrap",
  } as CSSProperties,

  disclosureTableCell: {
    padding: "3px 6px",
    borderBottom: `1px dotted ${BEVEL_SHADOW}`,
    verticalAlign: "top",
    lineHeight: 1.4,
  } as CSSProperties,

  // Bold-row variant — for the "Total" row at the bottom of the §29
  // energy table. Same border treatment as the regular row so the
  // body reads as a single coherent block; the bold weight signals
  // "summary line" without an extra rule above it.
  disclosureTableCellBold: {
    padding: "3px 6px",
    borderBottom: `1px dotted ${BEVEL_SHADOW}`,
    verticalAlign: "top",
    lineHeight: 1.4,
    fontWeight: 700,
  } as CSSProperties,

  // Right-aligned numeric body cell — tabular-nums so the digits
  // line up vertically across rows.
  disclosureTableCellNumeric: {
    padding: "3px 6px",
    borderBottom: `1px dotted ${BEVEL_SHADOW}`,
    verticalAlign: "top",
    lineHeight: 1.4,
    textAlign: "right",
    fontFamily: "Consolas, 'Courier New', monospace",
    fontVariantNumeric: "tabular-nums",
  } as CSSProperties,

  // Bold numeric — used for the Total column and the Total row in
  // the §29 energy table. Same monospace + tabular-nums treatment.
  disclosureTableCellNumericBold: {
    padding: "3px 6px",
    borderBottom: `1px dotted ${BEVEL_SHADOW}`,
    verticalAlign: "top",
    lineHeight: 1.4,
    textAlign: "right",
    fontFamily: "Consolas, 'Courier New', monospace",
    fontVariantNumeric: "tabular-nums",
    fontWeight: 700,
  } as CSSProperties,

  // Container for the inline image previews under the Supporting
  // documents table. Vertical stack with generous spacing so each
  // preview reads as its own block in the printed PDF.
  attachmentPreviews: {
    display: "flex",
    flexDirection: "column",
    gap: "12px",
    marginTop: "8px",
  } as CSSProperties,

  // One image preview — figure + caption. `breakInside: avoid`
  // keeps an image with its caption on the same printed page
  // (otherwise an oversize image lands at the bottom of page N
  // and the caption gets pushed to page N+1, which reads as a
  // typographical bug).
  attachmentPreview: {
    margin: 0,
    display: "flex",
    flexDirection: "column",
    gap: "4px",
    breakInside: "avoid",
  } as CSSProperties,

  // The image itself — `maxWidth: 100%` keeps it inside the page
  // content box, `maxHeight: 40vh` keeps it from blowing up to a
  // full-page screenshot on tall images. `objectFit: contain` so
  // a portrait certificate isn't stretched into a landscape
  // panorama. Border + slight padding read as "this is an
  // embedded asset" without dominating the page.
  attachmentPreviewImg: {
    display: "block",
    maxWidth: "100%",
    maxHeight: "40vh",
    objectFit: "contain",
    border: `1px solid ${BEVEL_SHADOW}`,
    padding: "2px",
    background: SURFACE_WINDOW,
  } as CSSProperties,

  // Caption below the image — "Metric · filename" so the reader
  // can trace each image back to which input attached it.
  attachmentPreviewCaption: {
    margin: 0,
    fontSize: "11px",
    color: COLORS.gray700,
    fontStyle: "italic",
    lineHeight: 1.4,
  } as CSSProperties,

  // Empty-row placeholder — italic, centred, muted. Same role as
  // the editor's empty state, but the report copy reads as a
  // factual statement ("None reported") rather than an interactive
  // affordance.
  disclosureTableEmpty: {
    padding: "6px",
    borderBottom: `1px dotted ${BEVEL_SHADOW}`,
    textAlign: "center",
    fontStyle: "italic",
    color: COLORS.gray700,
  } as CSSProperties,

  // Formula as a code block — sunken white surface inside the
  // primary-coloured metric block, so it visually reads as "this is
  // the source of the math". Same surface treatment as the editor's
  // formula textarea so the user recognises it.
  formulaBlock: {
    fontFamily: "Consolas, 'Courier New', monospace",
    fontSize: "12px",
    background: SURFACE_WINDOW,
    boxShadow: `inset 1px 1px 0 ${BEVEL_SHADOW}, inset -1px -1px 0 ${BEVEL_LIGHT}`,
    padding: "6px 8px",
    margin: 0,
    whiteSpace: "pre-wrap",
    wordBreak: "break-word",
  } as CSSProperties,

  // Components table — each row is one variable referenced in
  // `score = …`. Columns: Component, Direction, Range, Raw,
  // Normalized %, Share %, Contribution, Headroom.
  componentsTable: {
    width: "100%",
    borderCollapse: "collapse",
    fontSize: "12px",
  } as CSSProperties,

  // Wrapper applied around every table in the report. Tables have
  // mono content that can't compress (identifiers like
  // `carbon_intensity`, ranges like `0.02 – 0.2`, ESRS codes), so
  // on a narrow window the row's intrinsic minimum can exceed the
  // section's content width and the rightmost column gets clipped.
  // Wrapping in an `overflow-x: auto` container scrolls the table
  // horizontally inside its section instead of pushing the whole
  // article wider than the window. The print stylesheet in
  // `globals.css` forces `overflow: visible` on every descendant of
  // `.printable-report`, so this wrapper does NOT truncate the PDF
  // — the full table prints, paginated normally.
  //
  // `paddingBottom` puts breathing room between the table's last
  // dotted row border and the horizontal scrollbar. Browsers draw
  // the scrollbar inside the wrapper's padding-box at the bottom
  // edge, so without padding the scrollbar sits flush against the
  // last row — which reads as visual debris rather than a control.
  tableScroll: {
    width: "100%",
    overflowX: "auto",
    paddingBottom: "6px",
  } as CSSProperties,

  // Shared cell styles — table headers and body cells. Variants for
  // alignment and mono font (where the content is numeric or an
  // identifier). Kept as separate keys instead of a single
  // composable object so callsites read declaratively.
  thLeft: {
    textAlign: "left",
    fontWeight: 700,
    fontSize: "11px",
    textTransform: "uppercase",
    letterSpacing: "0.04em",
    color: SECTION_TITLE_COLOR,
    padding: "4px 6px 2px",
    borderBottom: `1px solid ${BEVEL_SHADOW}`,
  } as CSSProperties,

  thRight: {
    textAlign: "right",
    fontWeight: 700,
    fontSize: "11px",
    textTransform: "uppercase",
    letterSpacing: "0.04em",
    color: SECTION_TITLE_COLOR,
    padding: "4px 6px 2px",
    borderBottom: `1px solid ${BEVEL_SHADOW}`,
  } as CSSProperties,

  tdLeft: {
    padding: "2px 6px",
    borderBottom: `1px dotted ${BEVEL_SHADOW}`,
  } as CSSProperties,

  tdLeftMono: {
    padding: "2px 6px",
    fontFamily: "Consolas, 'Courier New', monospace",
    borderBottom: `1px dotted ${BEVEL_SHADOW}`,
  } as CSSProperties,

  tdLeftItalic: {
    padding: "2px 6px",
    fontStyle: "italic",
    color: COLORS.gray700,
    borderBottom: `1px dotted ${BEVEL_SHADOW}`,
  } as CSSProperties,

  tdRightMono: {
    padding: "2px 6px",
    fontFamily: "Consolas, 'Courier New', monospace",
    fontVariantNumeric: "tabular-nums",
    textAlign: "right",
    borderBottom: `1px dotted ${BEVEL_SHADOW}`,
  } as CSSProperties,

  // Sunken bar wrapper. The fill itself is rendered as an SVG
  // `<rect>` inside the wrapper — see `RatingBar` in
  // `ReportingCsrd.tsx`. SVG fills survive the browser's print
  // ink-saving stripping, so the colour-banded bar prints reliably
  // regardless of the user's "Background graphics" toggle. The
  // wrapper's own bevel via box-shadow is decorative and may or
  // may not survive print — that's acceptable, the bar's
  // information content is the fill.
  bar: {
    position: "relative",
    height: "12px",
    background: SURFACE_WINDOW,
    boxShadow: `inset 1px 1px 0 ${BEVEL_SHADOW}, inset 2px 2px 0 ${BEVEL_DARK}, inset -1px -1px 0 ${BEVEL_LIGHT}, inset -2px -2px 0 ${BEVEL_HILITE}`,
    overflow: "hidden",
  } as CSSProperties,

  // Footer — disclaimer + print button. Disclaimer set in slightly
  // smaller body text with a top rule to separate it from the last
  // metric block.
  footer: {
    marginTop: "auto",
    paddingTop: "10px",
    borderTop: `1px solid ${BEVEL_SHADOW}`,
    display: "flex",
    flexDirection: "column",
    gap: "10px",
  } as CSSProperties,

  disclaimer: {
    margin: 0,
    fontSize: "11px",
    color: COLORS.gray700,
    lineHeight: 1.5,
  } as CSSProperties,

  // Print button — Win2K raised bevel, same as Strategy's reset.
  // The `no-print` class on the element itself hides it during the
  // browser's print stylesheet (rule lives in `globals.css`).
  // Used by all top-of-page actions (Print / Export / Import) so
  // they read as a row of equivalent buttons rather than a
  // primary + secondary visual hierarchy — the user gets to decide
  // which one matters in their workflow.
  printButton: {
    appearance: "none",
    background: SURFACE_PRIMARY,
    color: TEXT_ON_PRIMARY,
    fontFamily: "inherit",
    fontSize: "13px",
    paddingTop: "4px",
    paddingRight: "12px",
    paddingBottom: "4px",
    paddingLeft: "12px",
    cursor: "pointer",
    border: "none",
    outline: "none",
    boxShadow: `inset 1px 1px 0 ${BEVEL_LIGHT}, inset 2px 2px 0 ${BEVEL_HILITE}, inset -1px -1px 0 ${BEVEL_DARK}, inset -2px -2px 0 ${BEVEL_SHADOW}`,
    flexShrink: 0,
    userSelect: "none",
  } as CSSProperties,

  // Hover / focus / pressed for `printButton` — same vocabulary as
  // the `resetButton` family used across the editor shells, so
  // every Win2K-flavoured action button in the app reacts to the
  // mouse / keyboard the same way. Hover lights the face up,
  // focus draws an inset dotted ring (visible regardless of bevel
  // state), pressed inverts the bevel direction + shifts the
  // label 1px down-right while preserving the bounding box.
  printButtonHover: {
    background: BEVEL_HILITE,
  } as CSSProperties,

  printButtonFocus: {
    outline: `1px dotted ${TEXT_ON_PRIMARY}`,
    outlineOffset: "-4px",
  } as CSSProperties,

  printButtonPressed: {
    boxShadow: `inset 1px 1px 0 ${BEVEL_DARK}, inset 2px 2px 0 ${BEVEL_SHADOW}, inset -1px -1px 0 ${BEVEL_LIGHT}, inset -2px -2px 0 ${BEVEL_HILITE}`,
    paddingTop: "5px",
    paddingLeft: "13px",
    paddingRight: "11px",
    paddingBottom: "3px",
  } as CSSProperties,

  // Win2K-style floating notification — used to flash a result
  // after Export / Import. Position-fixed so it never reflows the
  // report's content (a previous in-flow notice could shift the
  // entire document down by a line, which was distracting in a
  // long scrollable view). Bottom-right placement sits clear of
  // the title and the action buttons that fired the notification,
  // and mirrors the canonical Win2K balloon-tip corner. Auto-
  // dismisses after a few seconds; the user can also dismiss via
  // the title-bar × or the OK button below.
  notificationRoot: {
    position: "fixed",
    right: "30px",
    bottom: "50px",
    width: "340px",
    maxWidth: "calc(100vw - 60px)",
    background: SURFACE_PRIMARY,
    color: TEXT_ON_PRIMARY,
    fontFamily: FONT_SANS,
    boxShadow: `inset 1px 1px 0 ${BEVEL_LIGHT}, inset 2px 2px 0 ${BEVEL_HILITE}, inset -1px -1px 0 ${BEVEL_DARK}, inset -2px -2px 0 ${BEVEL_SHADOW}, 4px 4px 12px rgba(0, 0, 0, 0.25)`,
    // Above any window in the desktop (Window component renders
    // around z-index 10–50); 1000 keeps the notification on top
    // even if a maximized window is in front.
    zIndex: 1000,
    display: "flex",
    flexDirection: "column",
  } as CSSProperties,

  // Win2K title bar — active blue gradient, 30px tall to match the
  // main window's title bar (see `layout/window.ts`). Keeping the
  // notification at the same chrome height as a real window means
  // the × close button can reuse the standard 26×24 iconButton
  // dimensions instead of a shrunk-down variant.
  notificationTitleBar: {
    height: "30px",
    padding: "0 5px 0 10px",
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "5px",
    background: TITLE_BAR_ACTIVE,
    color: TEXT_ON_TITLE_BAR_ACTIVE,
    fontWeight: 700,
    fontSize: "14px",
    userSelect: "none",
    flexShrink: 0,
    margin: "3px 3px 0 3px",
  } as CSSProperties,

  notificationTitleText: {
    flex: 1,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  } as CSSProperties,

  // Title-bar × button — identical shape to the main window's
  // `iconButton` (26×24 with a 1-1 inset bevel) so the × glyph
  // reads the same regardless of whether the user is closing a
  // window or a notification. Geometry copied from
  // `layout/window.ts`; a future preset that re-skins those will
  // want to update both in lockstep.
  notificationCloseButton: {
    appearance: "none",
    border: "none",
    width: "26px",
    height: "24px",
    paddingTop: 0,
    paddingRight: 0,
    paddingBottom: 0,
    paddingLeft: 0,
    background: SURFACE_PRIMARY,
    color: TEXT_ON_PRIMARY,
    fontFamily: "inherit",
    fontSize: "13px",
    lineHeight: 1,
    cursor: "pointer",
    boxShadow: `inset 1px 1px 0 ${BEVEL_LIGHT}, inset -1px -1px 0 ${BEVEL_DARK}`,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    outline: "none",
    flexShrink: 0,
  } as CSSProperties,

  notificationCloseButtonPressed: {
    boxShadow: `inset 1px 1px 0 ${BEVEL_DARK}, inset -1px -1px 0 ${BEVEL_LIGHT}`,
    paddingTop: "1px",
    paddingLeft: "1px",
  } as CSSProperties,

  // Body of the notification — icon + message on the top, OK
  // button right-aligned below. Same vertical-stack pattern as a
  // Win2K MessageBox.
  notificationBody: {
    padding: "12px 12px 10px",
    display: "flex",
    flexDirection: "column",
    gap: "10px",
  } as CSSProperties,

  notificationContent: {
    display: "flex",
    flexDirection: "row",
    alignItems: "flex-start",
    gap: "10px",
  } as CSSProperties,

  // Icon glyph at the left of the message — sized like the
  // canonical MessageBox icon (~24px). Color set on the wrapping
  // span variant (success / error) below.
  notificationIcon: {
    fontSize: "22px",
    lineHeight: 1,
    flexShrink: 0,
    width: "24px",
    textAlign: "center",
  } as CSSProperties,

  // Green for the success variant — same hue family as the
  // syntax "number" green, which is the only green already
  // validated for contrast against the beige page.
  notificationIconSuccess: {
    color: COLORS.syntaxNumber,
  } as CSSProperties,

  // Red for the error variant — same `syntaxScore` red used by
  // the toolbar error in the prior in-flow design (4.5:1 on
  // beige, validated in the tokens module).
  notificationIconError: {
    color: COLORS.syntaxScore,
  } as CSSProperties,

  notificationMessage: {
    margin: 0,
    fontSize: "12px",
    lineHeight: 1.5,
    flex: 1,
    minWidth: 0,
    // Allow line-breaks inside long filenames / error sentences
    // without forcing the notification width to grow.
    overflowWrap: "anywhere",
  } as CSSProperties,

  notificationActions: {
    display: "flex",
    justifyContent: "flex-end",
  } as CSSProperties,

  // OK button — same shape as the `printButton` in this slice
  // (Win2K raised bevel, 4/12/4/12 padding, 13px text) so the
  // notification's primary action reads as a full-fledged button,
  // not a compact accent. `minWidth: 75px` is the classic Win2K
  // MessageBox button width (Microsoft's "Common Controls" default)
  // — gives the OK label enough breathing room without forcing a
  // wider button than the surrounding bevels.
  notificationOkButton: {
    appearance: "none",
    background: SURFACE_PRIMARY,
    color: TEXT_ON_PRIMARY,
    fontFamily: "inherit",
    fontSize: "13px",
    paddingTop: "4px",
    paddingRight: "12px",
    paddingBottom: "4px",
    paddingLeft: "12px",
    minWidth: "75px",
    cursor: "pointer",
    border: "none",
    outline: "none",
    boxShadow: `inset 1px 1px 0 ${BEVEL_LIGHT}, inset 2px 2px 0 ${BEVEL_HILITE}, inset -1px -1px 0 ${BEVEL_DARK}, inset -2px -2px 0 ${BEVEL_SHADOW}`,
    flexShrink: 0,
    userSelect: "none",
  } as CSSProperties,

  // Pressed state mirrors the canonical `buttonPressed` from the
  // guidedDisclosure slice: padding shifts (4→5/4→3, 12→13/12→11)
  // preserve the bounding box while nudging the label 1px down-
  // right, the classic Win2K press feedback.
  notificationOkButtonPressed: {
    boxShadow: `inset 1px 1px 0 ${BEVEL_DARK}, inset 2px 2px 0 ${BEVEL_SHADOW}, inset -1px -1px 0 ${BEVEL_LIGHT}, inset -2px -2px 0 ${BEVEL_HILITE}`,
    paddingTop: "5px",
    paddingLeft: "13px",
    paddingRight: "11px",
    paddingBottom: "3px",
  } as CSSProperties,

  notificationOkButtonFocus: {
    outline: `1px dotted ${TEXT_ON_PRIMARY}`,
    outlineOffset: "-4px",
  } as CSSProperties,
} as const;
