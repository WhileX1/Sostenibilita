"use client";

import { useRef, useState, type DragEvent, type ChangeEvent } from "react";
import { useTheme } from "@/lib/themes";
import { useButtonState } from "@/lib/ui/useButtonState";
import { DownloadIcon, PaperclipIcon } from "@/lib/ui/icons";
import {
  deleteAttachment,
  downloadAttachment,
  openAttachment,
  formatBytes,
  newAttachmentId,
  putAttachment,
} from "@/store/persist/attachments";
import { useAppDispatch } from "@/store/hooks";
import { addDocument, removeDocument, type FileRef } from "@/store/slices/metricsSlice";

// Unified supporting-documents widget — used by both the standard
// MetricEditor (scored E/S/G windows) and the GuidedDisclosure shell
// (VSME B1/B2/C1). One drop area + multi-file picker + a list of
// attached files with × to remove each. Files are persisted at the
// metric level via `MetricConfig.documents[]`; the previous per-input
// `InputDefinition.attachment` was retired in v6 because most real-
// world evidence (bilancio, registri infortuni, certificates) covers
// several inputs at once and pinning it to one was misleading.
//
// The component owns the IndexedDB write (`putAttachment`) and the
// `addDocument` / `removeDocument` dispatches so callers only have
// to point it at a `metricId` and a `documents` list and forget
// about the plumbing.
export interface DocumentDropZoneProps {
  metricId: string;
  documents: FileRef[];
  // Optional helper text rendered above the drop area; falls back to
  // a generic prompt when omitted.
  helper?: React.ReactNode;
}

export default function DocumentDropZone({
  metricId,
  documents,
  helper,
}: DocumentDropZoneProps) {
  const { theme } = useTheme();
  const styles = theme.documentDropZone;
  const dispatch = useAppDispatch();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragOver, setDragOver] = useState(false);
  // Track entering/leaving children so the highlight doesn't flicker
  // when the cursor crosses a nested element (a child's dragenter
  // fires before the parent's dragleave, so a plain boolean would
  // toggle off-then-on). Counting nested enters keeps the visual
  // state stable until the cursor genuinely leaves the drop zone.
  const dragCounterRef = useRef(0);

  // Hand off each dropped/picked file to IndexedDB + the slice. Done
  // sequentially rather than in parallel so a partial-write failure
  // (e.g. quota hit halfway) still surfaces the files that did make
  // it, and the user can retry the rest. Errors swallow the bytes
  // silently — the IndexedDB write throws; if it does, we just skip
  // the dispatch and the user sees the file didn't appear in the list.
  const ingest = async (files: FileList | File[]) => {
    for (const file of Array.from(files)) {
      const id = newAttachmentId();
      try {
        await putAttachment(id, file);
      } catch {
        continue;
      }
      dispatch(
        addDocument({
          metricId,
          document: {
            id,
            name: file.name,
            type: file.type,
            size: file.size,
          },
        }),
      );
    }
  };

  const onPickerChange = (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) void ingest(files);
    // Reset so picking the same filename twice still fires onChange
    // (default browser behaviour suppresses it).
    e.target.value = "";
  };

  const onDragEnter = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragCounterRef.current += 1;
    setDragOver(true);
  };
  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    // Required for `drop` to fire. The default browser behaviour is
    // to navigate to the file URL — preventDefault keeps us in-page.
    e.preventDefault();
  };
  const onDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
    if (dragCounterRef.current === 0) setDragOver(false);
  };
  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragCounterRef.current = 0;
    setDragOver(false);
    const files = e.dataTransfer?.files;
    if (files && files.length > 0) void ingest(files);
  };

  return (
    <fieldset style={styles.section}>
      <legend style={styles.legend}>Supporting documents</legend>
      {helper !== undefined ? (
        <p style={styles.helper}>{helper}</p>
      ) : (
        <p style={styles.helper}>
          Drop files here, or click the box to browse. Each disclosure can
          carry as many supporting documents as needed — bilancio, ISO
          certificates, policy PDFs, evidence registers — and they appear
          in the Reporting CSRD output&apos;s Supporting-documents appendix.
        </p>
      )}

      <input
        ref={fileInputRef}
        type="file"
        multiple
        style={{ display: "none" }}
        onChange={onPickerChange}
        aria-hidden
      />

      <DropZoneTarget
        styles={styles}
        dragOver={dragOver}
        onClick={() => fileInputRef.current?.click()}
        onDragEnter={onDragEnter}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      />

      {documents.length > 0 && (
        <ul style={styles.list}>
          {documents.map((doc) => (
            <AttachmentRow
              key={doc.id}
              doc={doc}
              styles={styles}
              onDownload={() => void downloadAttachment(doc)}
              onOpen={() => void openAttachment(doc)}
              onRemove={() => {
                void deleteAttachment(doc.id);
                dispatch(
                  removeDocument({ metricId, documentId: doc.id }),
                );
              }}
            />
          ))}
        </ul>
      )}
    </fieldset>
  );
}

type DropZoneStyles = ReturnType<
  typeof useTheme
>["theme"]["documentDropZone"];

// The click/drop target — pulled out of `DocumentDropZone` so the
// `useButtonState` hook can live at the top level of its own
// component (not inside the parent's tree where it'd be one hook
// call among many). Hover and focus react via the shared
// useButtonState; drag-over is independent (driven by the parent's
// `dragOver` flag, which counts drag-enter / drag-leave events on
// the children too — a state separate from "the pointer is over
// this element").
function DropZoneTarget({
  styles,
  dragOver,
  onClick,
  onDragEnter,
  onDragOver,
  onDragLeave,
  onDrop,
}: {
  styles: DropZoneStyles;
  dragOver: boolean;
  onClick: () => void;
  onDragEnter: (e: DragEvent<HTMLDivElement>) => void;
  onDragOver: (e: DragEvent<HTMLDivElement>) => void;
  onDragLeave: (e: DragEvent<HTMLDivElement>) => void;
  onDrop: (e: DragEvent<HTMLDivElement>) => void;
}) {
  const state = useButtonState();
  return (
    <div
      role="button"
      tabIndex={0}
      {...state.handlers}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onClick();
        }
      }}
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      style={{
        ...styles.dropZone,
        ...(state.state.hover && !dragOver ? styles.dropZoneHover : null),
        ...(state.state.focused ? styles.dropZoneFocus : null),
        ...(dragOver ? styles.dropZoneActive : null),
      }}
      aria-label="Upload supporting documents"
    >
      <span style={styles.dropZoneIcon} aria-hidden>
        <PaperclipIcon width={18} height={18} />
      </span>
      <span style={styles.dropZoneText}>
        {dragOver ? "Release to upload" : "Drop files here or click to browse"}
      </span>
      <span style={styles.dropZoneSubtext}>
        Multiple files supported · any type
      </span>
    </div>
  );
}

// One attached-file row — owns three `useButtonState` instances
// (one each for download / filename / remove). Extracted so the
// hooks can live at the top of a function instead of inside the
// parent's `.map`, which would violate Rules of Hooks. The buttons
// keep the visual layout from the inline version: paperclip on the
// far left, download icon next to it (fixed offset from the left
// so the icon column aligns across rows), filename link in the
// middle, size on the right of the link, × on the far right.
function AttachmentRow({
  doc,
  styles,
  onDownload,
  onOpen,
  onRemove,
}: {
  doc: FileRef;
  styles: DropZoneStyles;
  onDownload: () => void;
  onOpen: () => void;
  onRemove: () => void;
}) {
  const download = useButtonState();
  const link = useButtonState();
  const remove = useButtonState();
  return (
    <li style={styles.row}>
      <span style={styles.rowIcon} aria-hidden>
        <PaperclipIcon />
      </span>
      <button
        type="button"
        {...download.handlers}
        onClick={onDownload}
        style={{
          ...styles.rowDownload,
          ...(download.state.hover ? styles.rowDownloadHover : null),
          ...(download.state.focused ? styles.rowDownloadFocus : null),
          ...(download.state.pressed ? styles.rowDownloadPressed : null),
        }}
        aria-label={`Download ${doc.name}`}
        title={`Download ${doc.name}`}
      >
        <DownloadIcon />
      </button>
      <button
        type="button"
        {...link.handlers}
        onClick={onOpen}
        style={{
          ...styles.rowLink,
          ...(link.state.hover ? styles.rowLinkHover : null),
          ...(link.state.focused ? styles.rowLinkFocus : null),
        }}
        title={`Open ${doc.name}`}
      >
        {doc.name}
      </button>
      <span style={styles.rowSize}>{formatBytes(doc.size)}</span>
      <button
        type="button"
        {...remove.handlers}
        onClick={onRemove}
        style={{
          ...styles.rowRemove,
          ...(remove.state.hover ? styles.rowRemoveHover : null),
          ...(remove.state.focused ? styles.rowRemoveFocus : null),
          ...(remove.state.pressed ? styles.rowRemovePressed : null),
        }}
        aria-label={`Remove ${doc.name}`}
        title={`Remove ${doc.name}`}
      >
        ×
      </button>
    </li>
  );
}
