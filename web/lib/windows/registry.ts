import dynamic from "next/dynamic";
import type { ComponentType } from "react";
import {
  EnvironmentalFolder,
  GeneralFolder,
  GovernanceFolder,
  SocialFolder,
} from "@/components/pages/folder/folders";

// A "section" groups windows in the Start menu submenus. Names match the
// URL prefix so the section can be derived from the route if needed; we
// still keep it explicit on each definition for clarity.
//
// "General" carries the VSME B1/B2/C1 general-information disclosures —
// company profile, sustainability policies, business strategy. Their
// pages aren't scored 0..100 (they capture identification data and
// narrative governance content, not measurable performance), but they
// still need an editor, persistence, and a slot in the report. They
// live in their own area so the report can render them in a dedicated
// General-information block ahead of the E/S/G scored sections.
//
// "Objective" carries the *system outputs* — Rating ESG, Reporting
// CSRD, and the Strategy materiality-weights tool — that consume the
// scored metrics but produce nothing scored themselves.
export type WindowArea =
  | "General"
  | "Environmental"
  | "Social"
  | "Governance"
  | "Objective";

// `page` (default) → a real content window with formulas, inputs, scoring.
// `folder` → a navigational shell on the desktop and Start menu that
//   groups the children of one area. Folders carry no metric data,
//   no ESRS mapping, no score; their `Component` just renders a grid of
//   inner icons that open the underlying pages. The four area folders
//   (General, E, S, G) each have one; the Objective area has no folder
//   because its three entries are outputs, not metrics, and live loose
//   on the desktop next to the folders.
export type WindowKind = "page" | "folder";

export interface WindowDefinition {
  // Stable id — used as Redux key, deep-link mapping, registry lookup, and
  // (with `iconPath`) the SVG file path. Equal to `route.slice(1)` to avoid
  // divergence.
  id: string;
  title: string;
  route: string;
  area: WindowArea;
  // Defaults to "page" when omitted.
  kind?: WindowKind;
  // Marks an entry as a measurable ESG metric that contributes to the
  // overall score. The E/S/G windows are flagged; the Objective windows
  // (Reporting CSRD, Rating ESG, Strategy) are *outputs* / configuration
  // of the system itself and intentionally unflagged. The General
  // windows (Company Profile, Sustainability Policies, Business
  // Strategy) carry VSME disclosure data — they appear in the report
  // but don't produce a 0–100 rating, so they're unflagged here and
  // surfaced via `disclosure: true` instead.
  // `web/lib/scoring/config.ts` filters by this flag so adding a future
  // entry to any area without scoring is a one-field decision.
  scored?: boolean;
  // Marks an entry as a VSME general-information disclosure — captured
  // and persisted via the metric editor, included in the Reporting CSRD
  // output, but excluded from the materiality-weighted rating. Disjoint
  // from `scored`: a definition sets one or the other, never both.
  disclosure?: boolean;
  // ESRS topical anchor for scored metrics. Read by the Reporting CSRD
  // window to tag each section with its standards reference, and to
  // derive the "Topics not assessed" disclosure from any metric the
  // user has flagged `isMaterial: false` in the metric editor. Optional
  // — non-scored windows (Strategy / Rating ESG / Reporting CSRD) and
  // any future scored metric without a clear ESRS mapping can omit it.
  esrs?: { code: string; topic: string };
  // VSME standard anchor — Basic Module (B1–B11) or Comprehensive Module
  // (C1–C9) disclosure this entry implements. Surfaced in the Reporting
  // CSRD output and useful for users who want to navigate the editor by
  // the VSME table-of-contents. Optional: the three Objective outputs
  // and any future entry without a VSME mapping can omit it.
  vsme?: { code: string; module: "Basic" | "Comprehensive" };
  // Names of this metric's local inputs that should be exposed as
  // *facts* — values that other metrics can read transparently from
  // their formulas. The Company Profile (B1) is today the only fact
  // source: `total_employees`, `revenue_eur`, `balance_sheet_eur`,
  // `country` all live there and are consumed by the scored metrics
  // without local copies (no more "50 employees here, 47 there").
  // Identifier names listed here MUST match the metric's input names
  // exactly — the facts helper looks them up by name in `config.values`.
  factSource?: string[];
  // Selects which editor shell renders this entry's window. Optional;
  // omitted falls back to the standard MetricEditor (inputs + formula
  // DSL + score panel + sliders). Set to `"guided"` for VSME B1/B2/C1
  // and other narrative-heavy disclosures that get the no-formula,
  // section-based GuidedDisclosure component instead.
  template?: "metric" | "guided";
  // Lazy-loaded content. `next/dynamic` defers fetching the chunk until the
  // window actually mounts, so unopened pages cost nothing on initial load.
  Component: ComponentType;
}

// Order of entries here drives default desktop icon order and Start-menu
// section item order. Keep grouped by area, matching the previous sidebar.
//
// Folders come first per area so `DESKTOP_ITEMS` (folders + Objective)
// stays in display order without an extra sort: General folder,
// Environmental folder, Social folder, Governance folder, then the three
// Objective entries.
export const WINDOW_REGISTRY: Record<string, WindowDefinition> = {
  "folder/general": {
    id: "folder/general",
    title: "General",
    route: "/folder/general",
    area: "General",
    kind: "folder",
    Component: GeneralFolder,
  },
  "general/company-profile": {
    id: "general/company-profile",
    title: "Company Profile",
    route: "/general/company-profile",
    area: "General",
    disclosure: true,
    vsme: { code: "B1", module: "Basic" },
    template: "guided",
    // The fact sources every scored metric inherits — total_employees,
    // turnover, balance sheet, country. Naming matches the canonical
    // identifiers that the scored formulas already use, so a metric
    // like Health & Safety can write `incident_rate = recordable / hours
    // * 1000000 / total_employees` and the value flows in from here
    // without a local copy of the headcount.
    factSource: ["total_employees", "revenue_eur", "balance_sheet_eur", "country"],
    Component: dynamic(
      () => import("@/components/pages/general/CompanyProfile"),
    ),
  },
  "general/sustainability-policies": {
    id: "general/sustainability-policies",
    title: "Sustainability Policies",
    route: "/general/sustainability-policies",
    area: "General",
    disclosure: true,
    vsme: { code: "B2", module: "Basic" },
    template: "guided",
    Component: dynamic(
      () => import("@/components/pages/general/SustainabilityPolicies"),
    ),
  },
  "general/business-strategy": {
    id: "general/business-strategy",
    title: "Business Strategy",
    route: "/general/business-strategy",
    area: "General",
    disclosure: true,
    vsme: { code: "C1", module: "Comprehensive" },
    template: "guided",
    Component: dynamic(
      () => import("@/components/pages/general/BusinessStrategy"),
    ),
  },
  "folder/environmental": {
    id: "folder/environmental",
    title: "Environmental",
    route: "/folder/environmental",
    area: "Environmental",
    kind: "folder",
    Component: EnvironmentalFolder,
  },
  "environmental/energy-consumption": {
    id: "environmental/energy-consumption",
    title: "Energy Consumption",
    route: "/environmental/energy-consumption",
    area: "Environmental",
    scored: true,
    esrs: { code: "ESRS E1", topic: "Climate change — energy consumption" },
    vsme: { code: "B3", module: "Basic" },
    Component: dynamic(
      () => import("@/components/pages/environmental/EnergyConsumption"),
    ),
  },
  "environmental/co2-emissions": {
    id: "environmental/co2-emissions",
    title: "CO₂ Emissions",
    route: "/environmental/co2-emissions",
    area: "Environmental",
    scored: true,
    esrs: { code: "ESRS E1", topic: "Climate change — GHG emissions" },
    vsme: { code: "B3", module: "Basic" },
    Component: dynamic(
      () => import("@/components/pages/environmental/Co2Emissions"),
    ),
  },
  "environmental/pollution": {
    id: "environmental/pollution",
    title: "Pollution",
    route: "/environmental/pollution",
    area: "Environmental",
    scored: true,
    esrs: { code: "ESRS E2", topic: "Pollution of air, water and soil" },
    vsme: { code: "B4", module: "Basic" },
    Component: dynamic(
      () => import("@/components/pages/environmental/Pollution"),
    ),
  },
  "environmental/water-usage": {
    id: "environmental/water-usage",
    title: "Water",
    route: "/environmental/water-usage",
    area: "Environmental",
    scored: true,
    esrs: { code: "ESRS E3", topic: "Water and marine resources" },
    vsme: { code: "B6", module: "Basic" },
    Component: dynamic(
      () => import("@/components/pages/environmental/WaterUsage"),
    ),
  },
  "environmental/biodiversity": {
    id: "environmental/biodiversity",
    title: "Biodiversity",
    route: "/environmental/biodiversity",
    area: "Environmental",
    scored: true,
    esrs: { code: "ESRS E4", topic: "Biodiversity and ecosystems" },
    vsme: { code: "B5", module: "Basic" },
    Component: dynamic(
      () => import("@/components/pages/environmental/Biodiversity"),
    ),
  },
  "environmental/waste-management": {
    id: "environmental/waste-management",
    title: "Waste Management",
    route: "/environmental/waste-management",
    area: "Environmental",
    scored: true,
    esrs: { code: "ESRS E5", topic: "Resource use and circular economy" },
    vsme: { code: "B7", module: "Basic" },
    Component: dynamic(
      () => import("@/components/pages/environmental/WasteManagement"),
    ),
  },
  "environmental/ghg-targets": {
    id: "environmental/ghg-targets",
    title: "GHG Targets",
    route: "/environmental/ghg-targets",
    area: "Environmental",
    scored: true,
    esrs: { code: "ESRS E1", topic: "Climate change — GHG reduction targets" },
    vsme: { code: "C3", module: "Comprehensive" },
    Component: dynamic(
      () => import("@/components/pages/environmental/GhgTargets"),
    ),
  },
  "environmental/climate-risks": {
    id: "environmental/climate-risks",
    title: "Climate Risks",
    route: "/environmental/climate-risks",
    area: "Environmental",
    scored: true,
    esrs: { code: "ESRS E1", topic: "Climate change — physical & transition risks" },
    vsme: { code: "C4", module: "Comprehensive" },
    Component: dynamic(
      () => import("@/components/pages/environmental/ClimateRisks"),
    ),
  },
  "folder/social": {
    id: "folder/social",
    title: "Social",
    route: "/folder/social",
    area: "Social",
    kind: "folder",
    Component: SocialFolder,
  },
  "social/human-resources": {
    id: "social/human-resources",
    title: "Workforce",
    route: "/social/human-resources",
    area: "Social",
    scored: true,
    esrs: { code: "ESRS S1", topic: "Own workforce — employment & training" },
    vsme: { code: "B8", module: "Basic" },
    Component: dynamic(
      () => import("@/components/pages/social/HumanResources"),
    ),
  },
  "social/health-and-safety": {
    id: "social/health-and-safety",
    title: "Health and Safety",
    route: "/social/health-and-safety",
    area: "Social",
    scored: true,
    esrs: {
      code: "ESRS S1",
      topic: "Own workforce — occupational health & safety",
    },
    vsme: { code: "B9", module: "Basic" },
    Component: dynamic(
      () => import("@/components/pages/social/HealthAndSafety"),
    ),
  },
  "social/pay-and-training": {
    id: "social/pay-and-training",
    title: "Pay and Training",
    route: "/social/pay-and-training",
    area: "Social",
    scored: true,
    esrs: {
      code: "ESRS S1",
      topic: "Own workforce — remuneration, bargaining, training",
    },
    vsme: { code: "B10", module: "Basic" },
    Component: dynamic(
      () => import("@/components/pages/social/PayAndTraining"),
    ),
  },
  "social/inclusivity": {
    id: "social/inclusivity",
    title: "Diversity and Inclusion",
    route: "/social/inclusivity",
    area: "Social",
    scored: true,
    esrs: { code: "ESRS S1", topic: "Own workforce — diversity & inclusion" },
    vsme: { code: "C5", module: "Comprehensive" },
    Component: dynamic(
      () => import("@/components/pages/social/Inclusivity"),
    ),
  },
  "social/human-rights-policies": {
    id: "social/human-rights-policies",
    title: "Human Rights Policies",
    route: "/social/human-rights-policies",
    area: "Social",
    scored: true,
    esrs: { code: "ESRS S1", topic: "Own workforce — human rights policies" },
    vsme: { code: "C6", module: "Comprehensive" },
    Component: dynamic(
      () => import("@/components/pages/social/HumanRightsPolicies"),
    ),
  },
  "social/human-rights-incidents": {
    id: "social/human-rights-incidents",
    title: "Human Rights Incidents",
    route: "/social/human-rights-incidents",
    area: "Social",
    scored: true,
    esrs: {
      code: "ESRS S1/S2/S3/S4",
      topic: "Severe human rights incidents — workforce & value chain",
    },
    vsme: { code: "C7", module: "Comprehensive" },
    Component: dynamic(
      () => import("@/components/pages/social/HumanRightsIncidents"),
    ),
  },
  "folder/governance": {
    id: "folder/governance",
    title: "Governance",
    route: "/folder/governance",
    area: "Governance",
    kind: "folder",
    Component: GovernanceFolder,
  },
  "governance/cda": {
    id: "governance/cda",
    title: "Board Composition",
    route: "/governance/cda",
    area: "Governance",
    scored: true,
    esrs: { code: "ESRS 2 GOV-1", topic: "Governance — board composition" },
    vsme: { code: "C9", module: "Comprehensive" },
    Component: dynamic(() => import("@/components/pages/governance/Cda")),
  },
  "governance/ethics-and-compliance": {
    id: "governance/ethics-and-compliance",
    title: "Anti-corruption",
    route: "/governance/ethics-and-compliance",
    area: "Governance",
    scored: true,
    esrs: {
      code: "ESRS G1",
      topic: "Business conduct — ethics & anti-corruption",
    },
    vsme: { code: "B11", module: "Basic" },
    Component: dynamic(
      () => import("@/components/pages/governance/EthicsAndCompliance"),
    ),
  },
  "governance/controversial-sectors": {
    id: "governance/controversial-sectors",
    title: "Controversial Sectors",
    route: "/governance/controversial-sectors",
    area: "Governance",
    scored: true,
    esrs: {
      code: "ESRS G1",
      topic: "Business conduct — controversial sectors & EU benchmark alignment",
    },
    vsme: { code: "C8", module: "Comprehensive" },
    Component: dynamic(
      () => import("@/components/pages/governance/ControversialSectors"),
    ),
  },
  "objective/reporting-csrd": {
    id: "objective/reporting-csrd",
    title: "Reporting CSRD",
    route: "/objective/reporting-csrd",
    area: "Objective",
    Component: dynamic(
      () => import("@/components/pages/objective/ReportingCsrd"),
    ),
  },
  "objective/rating-esg": {
    id: "objective/rating-esg",
    title: "Rating ESG",
    route: "/objective/rating-esg",
    area: "Objective",
    Component: dynamic(
      () => import("@/components/pages/objective/RatingEsg"),
    ),
  },
  "objective/strategy": {
    id: "objective/strategy",
    title: "Strategy",
    route: "/objective/strategy",
    area: "Objective",
    Component: dynamic(() => import("@/components/pages/objective/Strategy")),
  },
};

export const WINDOW_DEFINITIONS: WindowDefinition[] =
  Object.values(WINDOW_REGISTRY);

// What renders directly on the desktop wallpaper. The scored E/S/G/General
// metrics are tucked inside their per-area folder, so the desktop only
// shows: 4 folders (General, E, S, G) + 3 Objective outputs (Reporting
// CSRD, Rating ESG, Strategy). The metric / disclosure windows are still
// in the registry and addressable by route — they just don't have a
// wallpaper icon. To open one, the user double-clicks the area folder
// and then the metric inside it (or uses the Start menu).
export const DESKTOP_ITEMS: WindowDefinition[] = WINDOW_DEFINITIONS.filter(
  (w) => w.kind === "folder" || w.area === "Objective",
);

// Convenience grouping for Start-menu rendering.
export const AREAS: WindowArea[] = [
  "General",
  "Environmental",
  "Social",
  "Governance",
  "Objective",
];

// Every registered window in an area, including the area's folder shell
// when one exists. Kept around for callers that want the *complete* list
// — not used by the Start menu (which wants pages only) or the folder
// view (which wants pages only). Use `pagesByArea` or `folderChildren`
// instead when those are the real intent.
export function windowsByArea(area: WindowArea): WindowDefinition[] {
  return WINDOW_DEFINITIONS.filter((w) => w.area === area);
}

// Real content windows in an area — folders excluded. Used by the Start
// menu: each E/S/G/General submenu lists the area's pages, and the
// Objective rows render flat (a folder grouping for three output windows
// would be more friction than navigation).
export function pagesByArea(area: WindowArea): WindowDefinition[] {
  return WINDOW_DEFINITIONS.filter(
    (w) => w.area === area && w.kind !== "folder",
  );
}

// The pages that live inside an area's folder window. Returns scored
// metrics for E/S/G and disclosure entries for General — the folder is
// the visual home for *all* the area's content windows regardless of
// whether they produce a rating. Calling with "Objective" returns an
// empty list (Objective has no folder).
export function folderChildren(area: WindowArea): WindowDefinition[] {
  return WINDOW_DEFINITIONS.filter(
    (w) => w.area === area && w.kind !== "folder",
  );
}

// Every folder shell, in registry order. Used by the folder window's
// left "quick access" panel — the panel lists the desktop plus all
// folders so the user can pivot between any of them without going back
// to the wallpaper. The caller decides how to mark the current folder.
export function allFolders(): WindowDefinition[] {
  return WINDOW_DEFINITIONS.filter((w) => w.kind === "folder");
}

export function getWindow(id: string): WindowDefinition | undefined {
  return WINDOW_REGISTRY[id];
}

export function findWindowByRoute(route: string): WindowDefinition | undefined {
  return WINDOW_DEFINITIONS.find((w) => w.route === route);
}

// Resolves the SVG icon for a window. Files live at
// `web/public/icons/<id>.svg`; the path scheme mirrors the registry id so
// adding a new entry only requires dropping a matching SVG into place.
// Folder ids (`folder/environmental` etc.) naturally land at
// `/icons/folder/<area>.svg` — the folder-shaped icons with the area
// badge embedded — without needing a special case here.
export function iconPath(def: WindowDefinition): string {
  return `/icons/${def.id}.svg`;
}

// Resolves the SVG icon for an area (the five groupings). Files live
// at `web/public/icons/areas/<area>.svg`. Kept separate from `iconPath` so
// area-level rows in the Start menu render a distinct symbol from any of
// their child windows.
export function areaIconPath(area: WindowArea): string {
  return `/icons/areas/${area.toLowerCase()}.svg`;
}
