// Section layout for the three VSME general-information disclosures
// (B1 Company Profile, B2 Sustainability Policies, C1 Business
// Strategy). Each entry tells the `GuidedDisclosure` component how
// to group the metric's inputs into themed blocks, what helper text
// to show alongside each block (typically the VSME paragraph
// reference), and the display order within each block.
//
// Kept in its own module — rather than baked into each page
// component or carried on the metric config in the slice — so the
// section layout is decoupled from the data: a future redesign
// re-uses the same MetricConfig with different section groupings
// without touching the slice or the persisted state.
//
// Input names listed in `inputs` MUST match the metric's input
// definitions in `metricsSlice.ts`. Unknown names are silently
// skipped at render time; inputs not listed in any section are
// rendered in a trailing "Other" block so a typo in the section
// config doesn't make data disappear from the editor.

export interface GuidedSection {
  // Heading shown above the section. Short, no trailing colon.
  title: string;
  // Optional one-line context — typically the VSME paragraph
  // reference and a sentence about what's expected. Rendered as
  // muted helper text under the heading.
  helper?: string;
  // Input names in display order. Must match `MetricConfig.inputs[i].name`
  // in the slice.
  inputs: string[];
}

export interface GuidedConfig {
  // Registry id this layout applies to.
  metricId: string;
  // Optional intro paragraph rendered at the top of the page,
  // between the header and the first section.
  intro?: string;
  sections: GuidedSection[];
}

export const GUIDED_CONFIGS: GuidedConfig[] = [
  {
    metricId: "general/company-profile",
    intro:
      "Basis-for-preparation disclosures required by VSME §24. These fields identify the undertaking and the scope of the report; downstream metrics (Energy, CO₂, Workforce, …) read the company size and country from here without asking again.",
    sections: [
      {
        title: "Identification",
        helper: "VSME §24(e) — legal form, NACE sector, country of operations.",
        inputs: ["legal_name", "legal_form", "nace_code", "country"],
      },
      {
        title: "Size & Operations",
        helper:
          "VSME §24(e) — balance sheet total, annual turnover, employee count. These three values feed every scored metric as shared facts.",
        inputs: ["balance_sheet_eur", "revenue_eur", "total_employees"],
      },
      {
        title: "Reporting basis",
        helper:
          "VSME §24(a)–(d), §12 — module choice (Option A vs B), reporting year, consolidation, certifications held, classified or sensitive omissions. List details and supporting context in the narrative below.",
        inputs: [
          "reports_comprehensive",
          "reporting_year",
          "report_consolidated",
          "has_certifications",
          "has_omissions",
        ],
      },
    ],
  },
  {
    metricId: "general/sustainability-policies",
    intro:
      "VSME §26 (Basic Module B2). Tick which of the four governance tools — practices, policies, future initiatives, monitoring targets — are in place; describe each one in the narrative below. If reporting on the Comprehensive Module too, the C2 enrichment (most senior level accountable) also lives in the narrative.",
    sections: [
      {
        title: "Maturity",
        helper:
          "Each tick records that the corresponding governance instrument exists; the narrative below explains what it covers.",
        inputs: [
          "has_practices",
          "has_policies",
          "policies_publicly_available",
          "has_future_initiatives",
          "has_targets",
        ],
      },
    ],
  },
  {
    metricId: "general/business-strategy",
    intro:
      "VSME §47 (Comprehensive Module C1). Describe the business model — products, markets, key relationships — and how strategic decisions relate to sustainability issues. The single tick records whether the strategy is documented in writing; the substance lives in the narrative below.",
    sections: [
      {
        title: "Documentation",
        inputs: ["strategy_documented"],
      },
    ],
  },
];

export function getGuidedConfig(metricId: string): GuidedConfig | undefined {
  return GUIDED_CONFIGS.find((c) => c.metricId === metricId);
}
