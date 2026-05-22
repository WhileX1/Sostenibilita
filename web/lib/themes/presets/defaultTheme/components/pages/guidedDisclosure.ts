import type { CSSProperties } from "react";
import {
  BEVEL_DARK,
  BEVEL_HILITE,
  BEVEL_LIGHT,
  BEVEL_SHADOW,
  FONT_SANS,
  SURFACE_PRIMARY,
  SURFACE_WINDOW,
  TEXT_ON_PRIMARY,
} from "../../constants";
import { COLORS } from "../../../../tokens";

// Win2K button factory — kept local so the reset button and the
// upload-evidence button share the same bevel + state machine, and
// match the equivalent buttons on the metric-editor page without
// importing across slice boundaries.
const buttonBase: CSSProperties = {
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
};

const buttonPressed: CSSProperties = {
  boxShadow: `inset 1px 1px 0 ${BEVEL_DARK}, inset 2px 2px 0 ${BEVEL_SHADOW}, inset -1px -1px 0 ${BEVEL_LIGHT}, inset -2px -2px 0 ${BEVEL_HILITE}`,
  paddingTop: "5px",
  paddingLeft: "13px",
  paddingRight: "11px",
  paddingBottom: "3px",
};

const buttonHover: CSSProperties = {
  background: BEVEL_HILITE,
};

const buttonFocus: CSSProperties = {
  outline: `1px dotted ${TEXT_ON_PRIMARY}`,
  outlineOffset: "-4px",
};

// Theme slice for the GuidedDisclosure editor — the no-formula
// section-based shell used by the VSME B1/B2/C1 general-information
// disclosures. Distinct from `metricEditor` because the chrome is
// quite different (sections instead of an inputs grid, narrative
// front-and-centre, no score panel), but shares the same Win2K
// vocabulary (bevels, fieldset legends, sunken text fields).
export const guidedDisclosure = {
  page: {
    fontFamily: FONT_SANS,
    color: TEXT_ON_PRIMARY,
    fontSize: "13px",
    display: "flex",
    flexDirection: "column",
    gap: "12px",
    minHeight: "100%",
  } as CSSProperties,

  header: {
    display: "flex",
    flexDirection: "column",
    gap: "4px",
  } as CSSProperties,

  title: {
    margin: 0,
    fontSize: "18px",
    fontWeight: 700,
  } as CSSProperties,

  // Pill-like chip with the VSME paragraph reference. Echoes the
  // ESRS tag on the metric editor for visual continuity.
  vsmeTag: {
    margin: 0,
    fontSize: "11px",
    color: COLORS.gray700,
  } as CSSProperties,

  intro: {
    margin: 0,
    lineHeight: 1.5,
  } as CSSProperties,

  section: {
    border: `1px solid ${BEVEL_DARK}`,
    padding: "6px 12px 10px",
    margin: 0,
    display: "flex",
    flexDirection: "column",
    gap: "8px",
  } as CSSProperties,

  // Narrative section uses the same thin-bordered fieldset look as
  // the data sections above it — the sunken-bevel character lives
  // on the inner textarea (`narrativeField`), which carries the
  // "this is the writing surface" visual weight on its own. A
  // double outline (fieldset's inset bevel + the textarea's bevel)
  // was the earlier attempt; it read as a nested border instead of
  // a single panel.
  narrativeSection: {
    border: `1px solid ${BEVEL_DARK}`,
    padding: "6px 12px 10px",
    margin: 0,
    display: "flex",
    flexDirection: "column",
    gap: "8px",
  } as CSSProperties,

  sectionLegend: {
    padding: "0 6px",
    fontWeight: 700,
  } as CSSProperties,

  sectionHelper: {
    margin: 0,
    fontSize: "12px",
    color: COLORS.gray700,
    lineHeight: 1.5,
  } as CSSProperties,

  // Vertical list of fields within a section. Wide enough breathing
  // room between fields that the layout doesn't read as a dense form,
  // but compact enough that all of B1 fits on one screen without
  // scrolling on a 1080p monitor.
  fieldList: {
    display: "flex",
    flexDirection: "column",
    gap: "8px",
  } as CSSProperties,

  // One labelled value cell — label row above, editor below, optional
  // attachment chip at the bottom. Defaults to width-fit; the number/
  // text fields cap themselves so a 14-digit balance sheet doesn't
  // stretch the layout.
  field: {
    display: "flex",
    flexDirection: "column",
    gap: "2px",
  } as CSSProperties,

  fieldLabelRow: {
    display: "flex",
    alignItems: "baseline",
    gap: "8px",
    flexWrap: "wrap",
  } as CSSProperties,

  fieldLabel: {
    fontWeight: 500,
  } as CSSProperties,

  // Asterisk marker rendered after the label of a `required: true`
  // input. Coloured `syntaxScore` red so it reads as "this matters"
  // — the same red the report uses for its alert tone. Bold and
  // tight against the label so the visual cue isn't swallowed by
  // the surrounding field-name chip on the right.
  requiredMark: {
    color: COLORS.syntaxScore,
    fontWeight: 700,
    marginLeft: "2px",
  } as CSSProperties,

  // Monospace identifier (the formula-DSL name) shown next to the
  // human-readable label. Useful when a developer / consultant is
  // looking at the on-screen form alongside the underlying schema.
  fieldName: {
    fontFamily: "Consolas, 'Courier New', monospace",
    fontSize: "11px",
    color: COLORS.gray700,
  } as CSSProperties,

  // The editor + attachment buttons share a single row so the
  // paperclip glyph doesn't get its own line of vertical space. The
  // input grows to its natural width (200 px for numbers, up to
  // 560 px for text) and the icon buttons sit immediately to its
  // right; the row's `maxWidth` leaves a small gutter so a fully-
  // expanded text input doesn't push the icons off the cap.
  fieldInputRow: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
    maxWidth: "620px",
  } as CSSProperties,

  numberField: {
    fontFamily: "inherit",
    fontSize: "13px",
    padding: "2px 6px",
    border: "none",
    outline: "none",
    background: SURFACE_WINDOW,
    boxShadow: `inset 1px 1px 0 ${BEVEL_SHADOW}, inset 2px 2px 0 ${BEVEL_DARK}, inset -1px -1px 0 ${BEVEL_LIGHT}, inset -2px -2px 0 ${BEVEL_HILITE}`,
    width: "200px",
    fontVariantNumeric: "tabular-nums",
  } as CSSProperties,

  textField: {
    fontFamily: "inherit",
    fontSize: "13px",
    padding: "2px 6px",
    border: "none",
    outline: "none",
    background: SURFACE_WINDOW,
    boxShadow: `inset 1px 1px 0 ${BEVEL_SHADOW}, inset 2px 2px 0 ${BEVEL_DARK}, inset -1px -1px 0 ${BEVEL_LIGHT}, inset -2px -2px 0 ${BEVEL_HILITE}`,
    // Grows to fill the row's leftover space (after the paperclip
    // and × buttons take their fixed ~24 px each); `minWidth: 0`
    // lets the input shrink below its content's intrinsic width so a
    // narrow window doesn't push the icons out of the row.
    flex: "1 1 auto",
    minWidth: 0,
    maxWidth: "560px",
    boxSizing: "border-box",
  } as CSSProperties,

  boolRow: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
  } as CSSProperties,

  boolHint: {
    fontSize: "12px",
    color: COLORS.gray700,
    fontStyle: "italic",
  } as CSSProperties,

  checkbox: {
    width: "13px",
    height: "13px",
    margin: 0,
  } as CSSProperties,

  // The narrative textarea — the heart of B2 and C1, so it takes the
  // bulk of the visual weight. Wide, tall, with a sunken bevel that
  // matches the inputs.
  narrativeField: {
    fontFamily: "inherit",
    fontSize: "13px",
    padding: "6px 8px",
    border: "none",
    outline: "none",
    background: SURFACE_WINDOW,
    boxShadow: `inset 1px 1px 0 ${BEVEL_SHADOW}, inset 2px 2px 0 ${BEVEL_DARK}, inset -1px -1px 0 ${BEVEL_LIGHT}, inset -2px -2px 0 ${BEVEL_HILITE}`,
    width: "100%",
    boxSizing: "border-box",
    resize: "vertical",
    lineHeight: 1.5,
  } as CSSProperties,

  // Materiality switch removed for the General-information
  // disclosures (B1/B2/C1) that this editor shell serves —
  // identification data and governance descriptions are not
  // "material vs not material" decisions, every undertaking has
  // them. The seven `materiality*` style keys that used to live
  // here were retired together with the corresponding panel.

  footer: {
    marginTop: "auto",
    display: "flex",
    justifyContent: "flex-end",
    paddingTop: "8px",
    borderTop: `1px solid ${BEVEL_SHADOW}`,
  } as CSSProperties,

  resetButton: buttonBase,
  resetButtonHover: buttonHover,
  resetButtonFocus: buttonFocus,
  resetButtonPressed: buttonPressed,

  // Horizontal-scroll wrapper for the structured-table editor.
  // A 6-column table (B1 sites) is wider than a typical metric
  // editor's column; clipping with `overflow-x: auto` keeps the
  // window from forcing a body-level scrollbar while leaving the
  // table fully readable on a narrow window.
  tableScroll: {
    overflowX: "auto",
    width: "100%",
  } as CSSProperties,

  // Win2K-flavoured data grid. Thin border between cells, header
  // row in inset gray with the bevel that matches the rest of the
  // chrome, no row striping (the seed currently has at most a
  // handful of rows; striping at this scale reads as noise rather
  // than signal).
  dataTable: {
    width: "100%",
    borderCollapse: "collapse",
    fontSize: "12px",
    tableLayout: "auto",
  } as CSSProperties,

  dataTableHeadCell: {
    textAlign: "left",
    padding: "4px 6px",
    background: SURFACE_PRIMARY,
    borderTop: `1px solid ${BEVEL_DARK}`,
    borderBottom: `1px solid ${BEVEL_DARK}`,
    borderLeft: `1px solid ${BEVEL_DARK}`,
    fontWeight: 700,
    whiteSpace: "nowrap",
  } as CSSProperties,

  // Trailing actions column — the per-row × button lives here.
  // Narrow + right-aligned + no left border, so the actions
  // column reads as a margin rather than another data column.
  dataTableActionsHead: {
    width: "28px",
    background: SURFACE_PRIMARY,
    borderTop: `1px solid ${BEVEL_DARK}`,
    borderBottom: `1px solid ${BEVEL_DARK}`,
    borderRight: `1px solid ${BEVEL_DARK}`,
  } as CSSProperties,

  dataTableCell: {
    padding: "3px 6px",
    borderBottom: `1px solid ${BEVEL_SHADOW}`,
    borderLeft: `1px solid ${BEVEL_DARK}`,
    verticalAlign: "middle",
  } as CSSProperties,

  dataTableActionsCell: {
    padding: "3px 4px",
    borderBottom: `1px solid ${BEVEL_SHADOW}`,
    borderRight: `1px solid ${BEVEL_DARK}`,
    textAlign: "center",
    verticalAlign: "middle",
    width: "28px",
  } as CSSProperties,

  // Empty-state cell that spans the whole row. Keeps the column
  // headers visible while signalling that no data has been
  // entered yet — friendlier than a bare button with no context.
  dataTableEmpty: {
    padding: "8px 6px",
    borderBottom: `1px solid ${BEVEL_SHADOW}`,
    borderLeft: `1px solid ${BEVEL_DARK}`,
    borderRight: `1px solid ${BEVEL_DARK}`,
    color: COLORS.gray700,
    fontStyle: "italic",
    textAlign: "center",
  } as CSSProperties,

  // Compact cell editors — the section-level `numberField` /
  // `textField` are sized for a one-per-row layout and would
  // blow out the table's column widths. These match the same
  // sunken-bevel look but flex to fill the cell.
  dataTableCellNumber: {
    fontFamily: "inherit",
    fontSize: "12px",
    padding: "1px 4px",
    border: "none",
    outline: "none",
    background: SURFACE_WINDOW,
    boxShadow: `inset 1px 1px 0 ${BEVEL_SHADOW}, inset 1px 1px 0 ${BEVEL_DARK}, inset -1px -1px 0 ${BEVEL_LIGHT}, inset -1px -1px 0 ${BEVEL_HILITE}`,
    width: "100%",
    boxSizing: "border-box",
    fontVariantNumeric: "tabular-nums",
    minWidth: "60px",
  } as CSSProperties,

  dataTableCellText: {
    fontFamily: "inherit",
    fontSize: "12px",
    padding: "1px 4px",
    border: "none",
    outline: "none",
    background: SURFACE_WINDOW,
    boxShadow: `inset 1px 1px 0 ${BEVEL_SHADOW}, inset 1px 1px 0 ${BEVEL_DARK}, inset -1px -1px 0 ${BEVEL_LIGHT}, inset -1px -1px 0 ${BEVEL_HILITE}`,
    width: "100%",
    boxSizing: "border-box",
    minWidth: "80px",
  } as CSSProperties,

  // The two action buttons sitting near the data grid: a primary
  // "+ Add row" below the table, and a small × on each row.
  //
  // Both carry their own *pressed* state instead of reusing the
  // generic `buttonPressed` from buttonBase. The generic press
  // shifts padding from (4, 12, 4, 12) to (5, 13, 3, 11), which is
  // a no-op on the Reset button (4 + 4 = 4 + 4) but resizes any
  // button whose base padding diverges from that geometry — the
  // exact regression that made the × glyph appear to "jump" when
  // clicked. The custom pressed states below shift content by
  // exactly 1px in each axis (same as the metricEditor's
  // removeButton pattern, kept private to that slice) while
  // preserving the bounding box. Hover and focus are still shared
  // with the page's Reset button because those don't perturb the
  // box.
  tableAddButton: {
    ...buttonBase,
    alignSelf: "flex-start",
    fontSize: "12px",
    paddingTop: "3px",
    paddingBottom: "3px",
    paddingLeft: "10px",
    paddingRight: "10px",
  } as CSSProperties,

  tableAddButtonPressed: {
    ...buttonPressed,
    paddingTop: "4px",
    paddingBottom: "2px",
    paddingLeft: "11px",
    paddingRight: "9px",
  } as CSSProperties,

  // Same size as the metricEditor's `removeButton` so the row-level
  // × glyph reads identically across the two editor shells (where
  // a user sees both — the GuidedDisclosure for B1/B2/C1 and the
  // MetricEditor for the scored metrics).
  tableRemoveButton: {
    ...buttonBase,
    paddingTop: "0",
    paddingBottom: "0",
    paddingLeft: "6px",
    paddingRight: "6px",
    fontSize: "14px",
    lineHeight: "20px",
    width: "24px",
    height: "22px",
  } as CSSProperties,

  tableRemoveButtonPressed: {
    ...buttonPressed,
    paddingTop: "1px",
    paddingLeft: "7px",
    paddingRight: "5px",
    paddingBottom: "-1px",
  } as CSSProperties,

  // Inline warning below the table when the user is under the
  // schema's `minRows`. Soft styling — the user might be mid-
  // entry, so it nudges rather than blocks.
  tableMinRowsWarning: {
    margin: 0,
    fontSize: "12px",
    color: COLORS.gray700,
    fontStyle: "italic",
  } as CSSProperties,
} as const;
