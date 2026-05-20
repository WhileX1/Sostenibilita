"use client";

import { useMemo, type ChangeEvent } from "react";
import { useTheme } from "@/lib/themes";
import { useButtonState } from "@/lib/ui/useButtonState";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  addTableRow,
  removeTableRow,
  resetMetric,
  setInputValue,
  setNarrative,
  setTableCell,
  type InputDefinition,
} from "@/store/slices/metricsSlice";
import { getWindow } from "@/lib/windows/registry";
import type { Value } from "@/lib/formula";
import { getGuidedConfig } from "@/lib/guided/sections";
import {
  defaultTableRow,
  getTableSchemas,
  type TableSchema,
} from "@/lib/guided/tables";
import DocumentDropZone from "@/components/documentDropZone/DocumentDropZone";

// Truthiness check for the `visibleWhen` gating on a table schema —
// kept module-level so the same rule is used by both the editor and
// the report renderer. A boolean input drives the gate directly; a
// numeric input is "on" when non-zero; a string is "on" when non-empty.
function isTableVisible(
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

// Editor shell for VSME B1/B2/C1 general-information disclosures.
// Different from the standard MetricEditor in three ways:
//   1. No formula DSL, no score panel, no slider weights — these
//      disclosures capture identification data and narrative content,
//      not measurable performance.
//   2. Inputs are grouped into themed sections (declared in
//      `lib/guided/sections.ts`) with optional VSME helper text per
//      section.
//   3. The narrative textarea is featured prominently — for B2 and C1
//      it carries the substance of the disclosure, not just a side
//      note.
//
// Reuses the metrics slice for persistence (same `MetricConfig`
// shape, same `setInputValue`/`setNarrative`/etc. reducers), so the
// data round-trips through localStorage identically to a scored
// metric and ends up in the same place in the Reporting CSRD output.
export interface GuidedDisclosureProps {
  metricId: string;
  title: string;
}

export default function GuidedDisclosure({
  metricId,
  title,
}: GuidedDisclosureProps) {
  const { theme } = useTheme();
  const styles = theme.pages.guidedDisclosure;
  const dispatch = useAppDispatch();
  const config = useAppSelector((s) => s.metrics.byId[metricId]);
  const def = getWindow(metricId);
  const guided = getGuidedConfig(metricId);

  // Inputs not listed in any section show up in a trailing "Other"
  // block — defensive against typos in the section config or stale
  // section defs that lag behind a seed update.
  const inputsByName = useMemo(() => {
    const map = new Map<string, InputDefinition>();
    for (const inp of config.inputs) map.set(inp.name, inp);
    return map;
  }, [config.inputs]);

  const orphanInputs = useMemo(() => {
    if (!guided) return config.inputs;
    const known = new Set(guided.sections.flatMap((s) => s.inputs));
    return config.inputs.filter((i) => !known.has(i.name));
  }, [config.inputs, guided]);

  // Table schemas declared in code (lib/guided/tables.ts); the rows
  // themselves live on `config.tables`. Visibility gating happens at
  // render time below — a hidden schema still ships its rows through
  // localStorage so toggling a `visibleWhen` flag doesn't erase data.
  const tableSchemas = useMemo(() => getTableSchemas(metricId), [metricId]);

  return (
    <div style={styles.page}>
      <header style={styles.header}>
        <h1 style={styles.title}>{title}</h1>
        {def?.vsme && (
          <p style={styles.vsmeTag}>
            <code>VSME {def.vsme.code}</code> ·{" "}
            {def.vsme.module === "Basic" ? "Basic Module" : "Comprehensive Module"}
          </p>
        )}
        {guided?.intro && <p style={styles.intro}>{guided.intro}</p>}
      </header>

      {/* B1 Company Profile, B2 Sustainability Policies, C1 Business
          Strategy are general-information disclosures, not topical
          assessments — every undertaking has a legal form, a set of
          policies (even if empty), and a business model, so a "not
          material" branch on these would be a semantic mismatch.
          The disclosures are always rendered; the toggle that used
          to live on top of the form is intentionally absent, and
          the persist sanitizer forces `isMaterial` back to `true`
          for any legacy blob that had it flipped off. */}
      {(guided?.sections ?? []).map((section, sectionIdx) => {
            const sectionInputs = section.inputs
              .map((name) => inputsByName.get(name))
              .filter((i): i is InputDefinition => i !== undefined);
            if (sectionInputs.length === 0) return null;
            return (
              <fieldset key={sectionIdx} style={styles.section}>
                <legend style={styles.sectionLegend}>{section.title}</legend>
                {section.helper && (
                  <p style={styles.sectionHelper}>{section.helper}</p>
                )}
                <div style={styles.fieldList}>
                  {sectionInputs.map((input) => (
                    <GuidedField
                      key={input.name}
                      input={input}
                      value={config.values[input.name]}
                      styles={styles}
                      onChangeValue={(value) =>
                        dispatch(
                          setInputValue({ metricId, name: input.name, value }),
                        )
                      }
                    />
                  ))}
                </div>
              </fieldset>
            );
          })}

          {orphanInputs.length > 0 && (
            <fieldset style={styles.section}>
              <legend style={styles.sectionLegend}>Other</legend>
              <p style={styles.sectionHelper}>
                Inputs not assigned to a section above — typically because the
                seed was updated but the section layout hasn&apos;t caught up.
              </p>
              <div style={styles.fieldList}>
                {orphanInputs.map((input) => (
                  <GuidedField
                    key={input.name}
                    input={input}
                    value={config.values[input.name]}
                    styles={styles}
                    onChangeValue={(value) =>
                      dispatch(
                        setInputValue({ metricId, name: input.name, value }),
                      )
                    }
                  />
                ))}
              </div>
            </fieldset>
          )}

          {tableSchemas.map((schema) =>
            isTableVisible(schema, config.values) ? (
              <TableSection
                key={schema.name}
                schema={schema}
                rows={config.tables?.[schema.name] ?? []}
                styles={styles}
                onAdd={() =>
                  dispatch(
                    addTableRow({
                      metricId,
                      table: schema.name,
                      row: defaultTableRow(schema),
                    }),
                  )
                }
                onRemove={(index) =>
                  dispatch(
                    removeTableRow({ metricId, table: schema.name, index }),
                  )
                }
                onSetCell={(index, column, value) =>
                  dispatch(
                    setTableCell({
                      metricId,
                      table: schema.name,
                      index,
                      column,
                      value,
                    }),
                  )
                }
              />
            ) : null,
          )}

          <fieldset style={styles.narrativeSection}>
            <legend style={styles.sectionLegend}>Narrative</legend>
            <p style={styles.sectionHelper}>
              Free-form description shown alongside the structured fields in
              the Reporting CSRD output. Paragraph breaks are preserved.
            </p>
            <textarea
              value={config.narrative ?? ""}
              onChange={(e) =>
                dispatch(setNarrative({ metricId, narrative: e.target.value }))
              }
              style={styles.narrativeField}
              rows={10}
              placeholder="Describe practices, policies, context, or any supporting commentary…"
            />
          </fieldset>

      <DocumentDropZone
        metricId={metricId}
        documents={config.documents ?? []}
      />

      <div style={styles.footer}>
        <ResetButton
          styles={styles}
          onReset={() => dispatch(resetMetric({ metricId }))}
        />
      </div>
    </div>
  );
}

type Styles = ReturnType<
  typeof useTheme
>["theme"]["pages"]["guidedDisclosure"];

// One labelled value cell — handles all three input kinds (number,
// boolean, string). Distinct from MetricEditor's `InputRow` because:
//   * No rename / no remove / no type change — disclosure inputs are
//     fixed by the seed; the user fills, doesn't define.
//   * No grid alignment with five sibling columns — each field is
//     its own row with the label above and the editor below.
//   * Booleans are rendered as a single labelled checkbox, not a
//     chip in a wide cell.
//   * No per-input attachment chip — disclosure-level evidence
//     lives in the DocumentsPanel below the narrative, since one
//     PDF typically backs several fields at once (e.g. the bilancio
//     covers turnover + balance sheet + employees together).
function GuidedField({
  input,
  value,
  styles,
  onChangeValue,
}: {
  input: InputDefinition;
  value: Value | undefined;
  styles: Styles;
  onChangeValue: (v: Value) => void;
}) {
  const label = input.label ?? input.name;
  return (
    <div style={styles.field}>
      <label style={styles.fieldLabelRow}>
        <span style={styles.fieldLabel}>
          {label}
          {input.required && (
            <span style={styles.requiredMark} aria-label="required">
              {" *"}
            </span>
          )}
        </span>
        <span style={styles.fieldName}>{input.name}</span>
      </label>
      <div style={styles.fieldInputRow}>
        {input.type === "boolean" ? (
          <label style={styles.boolRow}>
            <input
              type="checkbox"
              checked={value === true}
              onChange={(e) => onChangeValue(e.target.checked)}
              style={styles.checkbox}
            />
            <span style={styles.boolHint}>
              {value === true ? "Yes" : "No"}
            </span>
          </label>
        ) : input.type === "number" ? (
          <input
            type="number"
            min={input.nonNegative ? 0 : undefined}
            value={typeof value === "number" ? value : 0}
            onChange={(e: ChangeEvent<HTMLInputElement>) => {
              const n = Number(e.target.value);
              if (Number.isFinite(n)) onChangeValue(n);
            }}
            style={styles.numberField}
          />
        ) : (
          <input
            type="text"
            value={typeof value === "string" ? value : ""}
            onChange={(e: ChangeEvent<HTMLInputElement>) =>
              onChangeValue(e.target.value)
            }
            style={styles.textField}
          />
        )}
      </div>
    </div>
  );
}

function ResetButton({
  styles,
  onReset,
}: {
  styles: Styles;
  onReset: () => void;
}) {
  const state = useButtonState();
  return (
    <button
      type="button"
      {...state.handlers}
      onClick={onReset}
      style={{
        ...styles.resetButton,
        ...(state.state.hover ? styles.resetButtonHover : null),
        ...(state.state.focused ? styles.resetButtonFocus : null),
        ...(state.state.pressed ? styles.resetButtonPressed : null),
      }}
    >
      Reset to defaults
    </button>
  );
}

// One structured table — the editor surface for B1's sites,
// subsidiaries and certifications. Rendered as a fieldset matching
// the input sections above (so the chrome reads as another disclosure
// block), with an HTML <table> inside for the row × column grid.
// Each cell uses the column type's natural editor (number / text /
// checkbox); each row carries a × button on its right edge.
// "Add row" sits below the table; an empty table shows a placeholder
// row instead of a bare button, so the user always sees the column
// headers and understands the shape of the data they're about to enter.
function TableSection({
  schema,
  rows,
  styles,
  onAdd,
  onRemove,
  onSetCell,
}: {
  schema: TableSchema;
  rows: Record<string, Value>[];
  styles: Styles;
  onAdd: () => void;
  onRemove: (index: number) => void;
  onSetCell: (index: number, column: string, value: Value) => void;
}) {
  const belowMinRows =
    schema.minRows !== undefined && rows.length < schema.minRows;
  return (
    <fieldset style={styles.section}>
      <legend style={styles.sectionLegend}>{schema.title}</legend>
      {schema.helper && <p style={styles.sectionHelper}>{schema.helper}</p>}
      <div style={styles.tableScroll}>
        <table style={styles.dataTable}>
          <thead>
            <tr>
              {schema.columns.map((col) => (
                <th key={col.name} style={styles.dataTableHeadCell}>
                  {col.label ?? col.name}
                </th>
              ))}
              <th style={styles.dataTableActionsHead} aria-label="Row actions" />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={schema.columns.length + 1}
                  style={styles.dataTableEmpty}
                >
                  No rows yet — click <em>Add row</em> below.
                </td>
              </tr>
            ) : (
              rows.map((row, i) => (
                <tr key={i}>
                  {schema.columns.map((col) => (
                    <td key={col.name} style={styles.dataTableCell}>
                      <TableCellInput
                        column={col}
                        value={row[col.name]}
                        styles={styles}
                        onChange={(value) => onSetCell(i, col.name, value)}
                      />
                    </td>
                  ))}
                  <td style={styles.dataTableActionsCell}>
                    <TableRemoveButton
                      styles={styles}
                      onClick={() => onRemove(i)}
                    />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {belowMinRows && (
        <p style={styles.tableMinRowsWarning}>
          {schema.minRows === 1
            ? "At least one row is expected for this disclosure."
            : `At least ${schema.minRows} rows are expected for this disclosure.`}
        </p>
      )}
      <TableAddButton styles={styles} onClick={onAdd} />
    </fieldset>
  );
}

function TableCellInput({
  column,
  value,
  styles,
  onChange,
}: {
  column: { name: string; type: "number" | "boolean" | "string" };
  value: Value | undefined;
  styles: Styles;
  onChange: (v: Value) => void;
}) {
  if (column.type === "boolean") {
    return (
      <input
        type="checkbox"
        checked={value === true}
        onChange={(e) => onChange(e.target.checked)}
        style={styles.checkbox}
      />
    );
  }
  if (column.type === "number") {
    return (
      <input
        type="number"
        value={typeof value === "number" ? value : 0}
        onChange={(e: ChangeEvent<HTMLInputElement>) => {
          const n = Number(e.target.value);
          if (Number.isFinite(n)) onChange(n);
        }}
        style={styles.dataTableCellNumber}
      />
    );
  }
  return (
    <input
      type="text"
      value={typeof value === "string" ? value : ""}
      onChange={(e: ChangeEvent<HTMLInputElement>) => onChange(e.target.value)}
      style={styles.dataTableCellText}
    />
  );
}

function TableAddButton({
  styles,
  onClick,
}: {
  styles: Styles;
  onClick: () => void;
}) {
  const state = useButtonState();
  return (
    <button
      type="button"
      {...state.handlers}
      onClick={onClick}
      style={{
        ...styles.tableAddButton,
        ...(state.state.hover ? styles.resetButtonHover : null),
        ...(state.state.focused ? styles.resetButtonFocus : null),
        ...(state.state.pressed ? styles.tableAddButtonPressed : null),
      }}
    >
      + Add row
    </button>
  );
}

function TableRemoveButton({
  styles,
  onClick,
}: {
  styles: Styles;
  onClick: () => void;
}) {
  const state = useButtonState();
  return (
    <button
      type="button"
      {...state.handlers}
      onClick={onClick}
      aria-label="Remove row"
      style={{
        ...styles.tableRemoveButton,
        ...(state.state.hover ? styles.resetButtonHover : null),
        ...(state.state.focused ? styles.resetButtonFocus : null),
        ...(state.state.pressed ? styles.tableRemoveButtonPressed : null),
      }}
    >
      ×
    </button>
  );
}
