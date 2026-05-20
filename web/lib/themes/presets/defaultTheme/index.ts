import { bottombar } from "./components/layout/bottombar";
import { startButton } from "./components/layout/startButton";
import { startMenu } from "./components/layout/startMenu";
import { desktop } from "./components/layout/desktop";
import { desktopIcon } from "./components/layout/desktopIcon";
import { window } from "./components/layout/window";
import { taskbarButton } from "./components/layout/taskbarButton";
import { clock } from "./components/layout/clock";
import { documentDropZone } from "./components/documentDropZone";
import { strategy as objectiveStrategy } from "./components/pages/objective/strategy";
import { ratingEsg as objectiveRatingEsg } from "./components/pages/objective/ratingEsg";
import { reportingCsrd as objectiveReportingCsrd } from "./components/pages/objective/reportingCsrd";
import { metricEditor } from "./components/pages/metricEditor";
import { guidedDisclosure } from "./components/pages/guidedDisclosure";
import { folderView } from "./components/pages/folderView";

export const defaultTheme = {
  bottombar,
  startButton,
  startMenu,
  desktop,
  desktopIcon,
  window,
  taskbarButton,
  clock,
  // Cross-page widgets that aren't owned by a single editor — the
  // documents drop zone is rendered both inside the metric editor
  // (scored E/S/G pages) and inside the guided disclosure (B1/B2/C1),
  // so its theme slice lives at the top level rather than being
  // duplicated under each consumer's `pages` entry.
  documentDropZone,
  // Page-level slices live under `pages.<area>.<page>` (per-page chrome) or
  // `pages.<shared>` (chrome shared across pages, like `metricEditor` —
  // every scored E/S/G page renders the same editor shell). Add a new
  // entry here whenever a page grows enough Win2K-specific styling to
  // need its own slice.
  pages: {
    metricEditor,
    guidedDisclosure,
    folderView,
    objective: {
      strategy: objectiveStrategy,
      ratingEsg: objectiveRatingEsg,
      reportingCsrd: objectiveReportingCsrd,
    },
  },
} as const;

export type Theme = typeof defaultTheme;
