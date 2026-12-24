// The section chosen in the page's navigation.
import DashboardSection from './DashboardSection.jsx';
import ConsolidatedSection from './ConsolidatedSection.jsx';
import RevenueSection from './RevenueSection.jsx';
import ManpowerSection from './ManpowerSection.jsx';
import TravelSection from './TravelSection.jsx';
import OpexSection from './OpexSection.jsx';
import OverheadsSection from './OverheadsSection.jsx';
import ProfitabilitySection from './ProfitabilitySection.jsx';
import ReconSection from './ReconSection.jsx';
import SalesImport from './SalesImport.jsx';
import TeamCostImport from './TeamCostImport.jsx';
import OtherImport from './OtherImport.jsx';
import ExportCentre from './ExportCentre.jsx';
import AuditSection from './AuditSection.jsx';
import SettingsSection from './SettingsSection.jsx';

const SECTION = {
  dashboard: DashboardSection,
  consolidated: ConsolidatedSection,
  revenue: RevenueSection,
  manpower: ManpowerSection,
  travel: TravelSection,
  opex: OpexSection,
  overheads: OverheadsSection,
  profitability: ProfitabilitySection,
  recon: ReconSection,
  audit: AuditSection,
  settings: SettingsSection,
};
const IMPORT = { sales: SalesImport, teamcost: TeamCostImport, other: OtherImport, export: ExportCentre };

export default function SectionView({ section, tab }) {
  const View = section === 'import' ? IMPORT[tab] ?? ExportCentre : SECTION[section] ?? DashboardSection;
  return <View tab={tab} />;
}
