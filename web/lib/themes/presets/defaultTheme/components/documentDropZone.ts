import type { CSSProperties } from "react";
import {
  BEVEL_DARK,
  BEVEL_HILITE,
  BEVEL_LIGHT,
  BEVEL_SHADOW,
  SURFACE_PRIMARY,
  SURFACE_WINDOW,
  SYNTAX_INPUT,
  TEXT_ON_PRIMARY,
} from "../constants";
import { COLORS } from "../../../tokens";

// Shared Supporting-documents widget — used by every editor shell
// (the standard MetricEditor and the GuidedDisclosure). One drop
// zone + multi-file picker + a list of attached files with × to
// remove each.
//
// Lives at the top level of the theme (not under `pages.*`) because
// two editors consume it and the slice would otherwise have to be
// re-declared verbatim in two pages. The component renders inside
// whichever editor shell mounts it, so the styles only need to
// describe the widget's own chrome — outer spacing is the parent
// editor's job.
export const documentDropZone = {
  section: {
    border: `1px solid ${BEVEL_DARK}`,
    padding: "6px 12px 10px",
    margin: 0,
    display: "flex",
    flexDirection: "column",
    gap: "8px",
  } as CSSProperties,

  legend: {
    padding: "0 6px",
    fontWeight: 700,
  } as CSSProperties,

  helper: {
    margin: 0,
    fontSize: "12px",
    color: COLORS.gray700,
    lineHeight: 1.5,
  } as CSSProperties,

  // The drop target — large enough that "throw a PDF at it" feels
  // natural, dashed border so it reads as a dropzone (not a button),
  // and tabbable so keyboard users can Enter/Space to open the
  // picker. Click anywhere on the surface opens the OS file picker
  // too, matching the same affordance pattern as a file upload card.
  dropZone: {
    border: `1px dashed ${BEVEL_DARK}`,
    padding: "16px 12px",
    background: SURFACE_WINDOW,
    cursor: "pointer",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "4px",
    textAlign: "center",
    outline: "none",
    transition: "background 0.1s linear",
  } as CSSProperties,

  // Drag-over feedback: subtle tint + slightly darker dashed border
  // so the user sees the target is live without the entire panel
  // flashing. Plays nice with the Win2K dark-blue selection palette
  // by leaning into the same accent that highlights menu items.
  dropZoneActive: {
    background: COLORS.gray200,
    borderStyle: "dashed",
    borderColor: SYNTAX_INPUT,
  } as CSSProperties,

  // Pointer hover for the drop zone — softer tint than the
  // drag-over state so the two affordances are distinguishable
  // (hover = "you can click", drag-over = "release to upload").
  dropZoneHover: {
    background: COLORS.gray200,
  } as CSSProperties,

  // Keyboard-focus ring. Without this the `outline: none` on
  // `dropZone` would make Tab-navigation invisible — bad for
  // accessibility. Dotted offset-inward outline matches the
  // pattern used by the Start button and metric-editor buttons.
  dropZoneFocus: {
    outline: `1px dotted ${TEXT_ON_PRIMARY}`,
    outlineOffset: "-4px",
  } as CSSProperties,

  dropZoneIcon: {
    display: "inline-flex",
    color: SYNTAX_INPUT,
  } as CSSProperties,

  dropZoneText: {
    fontWeight: 700,
    fontSize: "13px",
  } as CSSProperties,

  dropZoneSubtext: {
    fontSize: "11px",
    color: COLORS.gray700,
  } as CSSProperties,

  // Already-attached files listed below the drop area. Each row
  // shares a thin raised bevel so the list reads as a stack of
  // discrete cards; the filename grows to fill the row while size +
  // remove × stay at intrinsic width on the right.
  list: {
    listStyle: "none",
    margin: 0,
    padding: 0,
    display: "flex",
    flexDirection: "column",
    gap: "4px",
  } as CSSProperties,

  row: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    padding: "2px 4px",
    background: SURFACE_WINDOW,
    boxShadow: `inset 1px 1px 0 ${BEVEL_LIGHT}, inset -1px -1px 0 ${BEVEL_DARK}`,
  } as CSSProperties,

  rowIcon: {
    display: "inline-flex",
    alignItems: "center",
    color: SYNTAX_INPUT,
    flexShrink: 0,
  } as CSSProperties,

  rowLink: {
    appearance: "none",
    background: "none",
    border: "none",
    color: TEXT_ON_PRIMARY,
    cursor: "pointer",
    padding: 0,
    fontFamily: "inherit",
    fontSize: "13px",
    textDecoration: "underline",
    textAlign: "left",
    flex: "1 1 auto",
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    outline: "none",
  } as CSSProperties,

  // Hover on the filename link — shifts the colour to the same
  // azure used for input identifiers in the formula editor, so
  // hovering reads as "this is a link" without changing the
  // bevels around it.
  rowLinkHover: {
    color: SYNTAX_INPUT,
  } as CSSProperties,

  // Keyboard focus on the filename — dotted outline matching the
  // dropzone's focus style so Tab-navigation across the widget
  // tells a single story.
  rowLinkFocus: {
    outline: `1px dotted ${TEXT_ON_PRIMARY}`,
    outlineOffset: "1px",
  } as CSSProperties,

  rowSize: {
    fontSize: "11px",
    color: COLORS.gray700,
    fontVariantNumeric: "tabular-nums",
    flexShrink: 0,
  } as CSSProperties,

  rowRemove: {
    appearance: "none",
    background: SURFACE_PRIMARY,
    border: `1px solid ${BEVEL_DARK}`,
    color: COLORS.gray700,
    cursor: "pointer",
    fontFamily: "inherit",
    fontSize: "14px",
    fontWeight: 700,
    // Padding declared as four longhand sides (rather than the
    // `padding: 0` shorthand) so the pressed-state override below
    // can bump `paddingTop` / `paddingLeft` to 1px without React
    // warning about mixing shorthand + longhand on the same
    // property during state transitions.
    paddingTop: 0,
    paddingRight: 0,
    paddingBottom: 0,
    paddingLeft: 0,
    width: "20px",
    height: "20px",
    lineHeight: "16px",
    flexShrink: 0,
    outline: "none",
  } as CSSProperties,

  // Hover / focus / pressed for the row × button — same vocabulary
  // as the metric-editor's remove button so the two read as the
  // same control across the editor shells. Hover lights up the
  // face with BEVEL_HILITE (gray200), focus draws a dotted ring
  // inside the 20×20 box, pressed inverts the bevel direction +
  // shifts the glyph 1px down-right (the classic Win2K press
  // feedback) without resizing the bounding box.
  rowRemoveHover: {
    background: BEVEL_HILITE,
  } as CSSProperties,

  rowRemoveFocus: {
    outline: `1px dotted ${TEXT_ON_PRIMARY}`,
    outlineOffset: "-3px",
  } as CSSProperties,

  rowRemovePressed: {
    background: BEVEL_HILITE,
    boxShadow: `inset 1px 1px 0 ${BEVEL_SHADOW}, inset -1px -1px 0 ${BEVEL_LIGHT}`,
    paddingTop: "1px",
    paddingLeft: "1px",
  } as CSSProperties,

  // Per-row download icon button — same Win2K mini-button shape as
  // `rowRemove` so the two action buttons in the row read as
  // siblings, with `rowDownload` sitting at a fixed offset from the
  // left (right after the paperclip) and `rowRemove` anchored to
  // the right edge of the row. Same 20×20 footprint, lighter
  // semantic weight (informational icon vs the × destructive
  // action) — the SVG glyph carries that distinction.
  rowDownload: {
    appearance: "none",
    background: SURFACE_PRIMARY,
    border: `1px solid ${BEVEL_DARK}`,
    color: COLORS.gray700,
    cursor: "pointer",
    fontFamily: "inherit",
    // Longhand padding sides — same reason as `rowRemove` above
    // (the pressed state shifts `paddingTop` / `paddingLeft` by
    // 1px, and React warns when shorthand and longhand of the
    // same property toggle across renders).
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

  // Hover / focus / pressed for the download icon button — shares
  // the same vocabulary as `rowRemove*` because they're the same
  // physical button shape with a different glyph. Keeping the
  // styles symmetric means the two icons feel like one consistent
  // toolset rather than two unrelated controls.
  rowDownloadHover: {
    background: BEVEL_HILITE,
  } as CSSProperties,

  rowDownloadFocus: {
    outline: `1px dotted ${TEXT_ON_PRIMARY}`,
    outlineOffset: "-3px",
  } as CSSProperties,

  rowDownloadPressed: {
    background: BEVEL_HILITE,
    boxShadow: `inset 1px 1px 0 ${BEVEL_SHADOW}, inset -1px -1px 0 ${BEVEL_LIGHT}`,
    paddingTop: "1px",
    paddingLeft: "1px",
  } as CSSProperties,
} as const;
