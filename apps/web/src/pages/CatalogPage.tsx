import { NumberingPanel } from '../components/NumberingPanel';
import { PricesPanel } from '../components/PricesPanel';
import { ImportPanel } from '../components/ImportPanel';
import { DrivesPanel } from '../components/DrivesPanel';
import { PumpTypesPanel } from '../components/PumpTypesPanel';
import { useSalesView } from '../stores/viewModeStore';
import { SectionTabs } from '../components/catalog/SectionTabs';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import { useTabParam, tabSlug } from '../lib/tabParam';
import { PumpsPanel } from '../components/catalog/PumpsPanel';
import { MaterialsPanel } from '../components/catalog/MaterialsPanel';
import { MotorsPanel } from '../components/catalog/MotorsPanel';
import { ComponentsPanel } from '../components/catalog/ComponentsPanel';

const SUB_TABS = ['Pumps', 'Pump types', 'Materials', 'Motors', 'Drives', 'Components', 'Part numbers', 'Prices', 'Import'] as const;
type SubTab = typeof SUB_TABS[number];
// Set-up tabs the Simple view keeps under "More"
const SETUP_TABS: SubTab[] = ['Pump types', 'Components', 'Part numbers'];

export function CatalogPage() {
  useDocumentTitle('Catalog');
  // The open tab is in the address (?tab=prices), so Back, reload and shared links keep it.
  const [openKey, searchFor] = useTabParam(SUB_TABS.map(tabSlug), 'pumps');
  const activeTab = SUB_TABS.find(t => tabSlug(t) === openKey) ?? 'Pumps';

  const sales = useSalesView();
  const shown = SUB_TABS.filter(t => !sales || !SETUP_TABS.includes(t) || t === activeTab);
  const folded = SUB_TABS.filter(t => !shown.includes(t));

  return (
    <div>
      <h1 className="mb-3 text-2xl font-bold text-ink">Catalog</h1>
      <SectionTabs label="Catalog sections" moreLabel="More catalog tabs" active={openKey} searchFor={searchFor}
        tabs={shown.map(t => [tabSlug(t), t] as const)} folded={folded.map(t => [tabSlug(t), t] as const)} />
      {activeTab === 'Pumps' && <PumpsPanel />}
      {activeTab === 'Pump types' && <PumpTypesPanel />}
      {activeTab === 'Materials' && <MaterialsPanel />}
      {activeTab === 'Motors' && <MotorsPanel />}
      {activeTab === 'Drives' && <DrivesPanel />}
      {activeTab === 'Components' && <ComponentsPanel />}
      {activeTab === 'Part numbers' && <NumberingPanel />}
      {activeTab === 'Prices' && <PricesPanel />}
      {activeTab === 'Import' && <ImportPanel />}
    </div>
  );
}
