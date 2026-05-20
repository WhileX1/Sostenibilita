// Shared icon glyphs reused across editor shells (the metric editor's
// inputs grid and the guided-disclosure field list). Kept as SVGs
// (not emoji) so they're monochrome, themeable via `currentColor`,
// and crisp in the Win2K shell — same reasoning as the SVG rating
// bars in Rating ESG / Reporting CSRD.

// Paperclip glyph for the attach / evidence buttons. Sized 11x11 to
// fit comfortably inside a Win2K bevelled mini-button without
// crowding the bevel; `width` / `height` props let callers scale it
// up if a different shell wants a larger affordance.
export function PaperclipIcon({
  width = 11,
  height = 11,
}: {
  width?: number;
  height?: number;
}) {
  return (
    <svg
      width={width}
      height={height}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      style={{ display: "block" }}
    >
      <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
    </svg>
  );
}

// Download glyph (downward arrow + tray) for the per-row save-to-
// disk button next to each attached document. Pairs visually with
// the "click the filename to open" affordance: an explicit second
// action surface for users who want a local copy rather than the
// browser's inline viewer. Sized to match `PaperclipIcon` so the
// two read as siblings in the row.
export function DownloadIcon({
  width = 11,
  height = 11,
}: {
  width?: number;
  height?: number;
}) {
  return (
    <svg
      width={width}
      height={height}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      style={{ display: "block" }}
    >
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="7 10 12 15 17 10" />
      <line x1="12" y1="15" x2="12" y2="3" />
    </svg>
  );
}
