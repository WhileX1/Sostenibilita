// Structured tables that accompany a guided disclosure metric.
//
// VSME §24 requires identification data — sites with geolocation,
// subsidiaries when consolidated, certifications & labels — that is
// inherently a list of rows: site by site, subsidiary by subsidiary.
// Stuffing the data into the narrative textarea loses the structure;
// it becomes neither machine-readable nor reliably exportable, and a
// downstream JSON export would have to ship a free-form paragraph
// where a JSON array belongs.
//
// Each entry here defines a fixed column set the user fills row by
// row. The schema is *code* (not user-editable): the columns the
// standard requires are stable across deployments and shouldn't be
// migrated as part of persisted state. Only the *data* (rows) lives
// on `MetricConfig.tables` and round-trips through localStorage.
//
// The matchup between schema and data is name-based: each table's
// `name` keys into `MetricConfig.tables[name]`, exactly like input
// names key into `values`. Renaming a table is a breaking change to
// the persisted shape (handled at the persist-sanitize layer).
//
// Visibility — `visibleWhen` names an input on the *same* metric;
// the editor and the report render the table only when that input is
// truthy. Used for B1's Subsidiaries (consolidated reports only) and
// Certifications (only when the company claims any). The slice never
// inspects `visibleWhen` — data persists even while hidden, so a
// toggle off / on doesn't wipe the user's entries.

import type { Value } from "@/lib/formula";

export type TableColumnType = "number" | "boolean" | "string";

export interface TableColumn {
  // Identifier-style key for the row record. Must be unique within
  // the table; the runtime stores row data as `Record<name, Value>`,
  // so a duplicate name silently overwrites.
  name: string;
  type: TableColumnType;
  // Human-facing column header rendered above the cell inputs in the
  // editor and as the `<th>` in the printed report. Falls back to
  // `name` when absent.
  label?: string;
}

export interface TableSchema {
  // Identifier key into `MetricConfig.tables`. Same naming rules as
  // an input name; renaming is a breaking persistence change.
  name: string;
  // Section title shown in the editor fieldset legend and as the
  // table caption in the printed report.
  title: string;
  // Optional one-line VSME paragraph reference / explanatory note,
  // rendered as muted helper text under the title. Same role as
  // `GuidedSection.helper`.
  helper?: string;
  columns: TableColumn[];
  // Optional minimum row count — surfaced as a warning in the
  // editor when violated, but never enforced (the user might be
  // mid-data-entry). For B1 sites: minRows = 1, since "no sites"
  // contradicts the existence of an undertaking.
  minRows?: number;
  // Input name on the same metric whose truthy value gates the
  // table's visibility. When the named input is false/0/empty, the
  // editor and the report skip the table; data is preserved either
  // way. Omit to render unconditionally.
  visibleWhen?: string;
}

export type TableRow = Record<string, Value>;

// Build a fresh row matching a schema, with each column initialised
// to its type-default (0 / false / ""). Used by the editor when the
// user clicks "Add row" and by the persist sanitizer when an
// existing row is missing a column the schema now declares.
export function defaultTableRow(schema: TableSchema): TableRow {
  const row: TableRow = {};
  for (const col of schema.columns) {
    if (col.type === "number") row[col.name] = 0;
    else if (col.type === "boolean") row[col.name] = false;
    else row[col.name] = "";
  }
  return row;
}

// Table schemas keyed by metric id. A metric without an entry here
// has no structured tables; today only the VSME B1 disclosure uses
// them. Future entries (e.g. a Scope 3 categories table on the
// CO₂ Emissions metric) just add a key.
export const TABLE_SCHEMAS: Record<string, TableSchema[]> = {
  "general/company-profile": [
    {
      name: "sites",
      title: "Sites & geolocation",
      helper:
        "VSME §24(e)(vi)(vii), §73–75 — list every site owned, leased or managed, with coordinates to 5 decimal places (e.g. 45.46420, 9.19000).",
      minRows: 1,
      columns: [
        { name: "label", type: "string", label: "Site" },
        { name: "address", type: "string", label: "Address" },
        { name: "postal_code", type: "string", label: "Postal code" },
        { name: "city", type: "string", label: "City" },
        { name: "country", type: "string", label: "Country" },
        { name: "coordinates", type: "string", label: "Coordinates (lat, lon)" },
      ],
    },
    {
      name: "subsidiaries",
      title: "Subsidiaries covered",
      helper:
        "VSME §24(d) — list every subsidiary included in this consolidated report, with its registered address. Only shown when the report is consolidated.",
      visibleWhen: "report_consolidated",
      columns: [
        { name: "name", type: "string", label: "Registered name" },
        { name: "address", type: "string", label: "Registered address" },
      ],
    },
    {
      name: "certifications",
      title: "Certifications & labels",
      helper:
        "VSME §25 — sustainability certifications or labels held, with issuer, date and (where relevant) rating or score.",
      visibleWhen: "has_certifications",
      columns: [
        { name: "name", type: "string", label: "Name" },
        { name: "issuer", type: "string", label: "Issuer" },
        { name: "date", type: "string", label: "Date awarded" },
        { name: "rating", type: "string", label: "Rating / score" },
      ],
    },
  ],
};

export function getTableSchemas(metricId: string): TableSchema[] {
  return TABLE_SCHEMAS[metricId] ?? [];
}

export function getTableSchema(
  metricId: string,
  name: string,
): TableSchema | undefined {
  return getTableSchemas(metricId).find((t) => t.name === name);
}
