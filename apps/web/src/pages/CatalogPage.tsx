import { Link, useNavigate } from 'react-router-dom';
import { NumberingPanel } from '../components/NumberingPanel';
import { PricesPanel } from '../components/PricesPanel';
import { ImportPanel } from '../components/ImportPanel';
import { DrivesPanel } from '../components/DrivesPanel';
import { PumpTypesPanel } from '../components/PumpTypesPanel';
import { useSalesView } from '../stores/viewModeStore';
import { MoreMenu } from '../components/MoreMenu';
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

  const navigate = useNavigate();
  const sales = useSalesView();
  const shown = SUB_TABS.filter(t => !sales || !SETUP_TABS.includes(t) || t === activeTab);
  const folded = SUB_TABS.filter(t => !shown.includes(t));

  return (
    <div>
      <h1 className="text-xl font-semibold text-zinc-100 mb-4">Catalog</h1>
      <nav aria-label="Catalog sections" className="flex flex-wrap items-center border-b border-zinc-800 mb-6">
        {shown.map(tab => (
          <Link
            key={tab}
            to={{ search: searchFor(tabSlug(tab)) }}
            aria-current={activeTab === tab ? 'page' : undefined}
            className={`px-3 sm:px-4 py-2 text-sm font-medium whitespace-nowrap border-b-2 transition-colors ${
              activeTab === tab
                ? 'border-blue-500 text-blue-400'
                : 'border-transparent text-zinc-500 hover:text-zinc-300'
            }`}
          >
            {tab}
          </Link>
        ))}
        <MoreMenu
          label="More catalog tabs"
          button={<>More <span aria-hidden="true">▾</span></>}
          buttonClassName="px-3 sm:px-4 py-2 text-sm font-medium whitespace-nowrap text-zinc-500 hover:text-zinc-300"
          items={folded.map(t => ({ label: t, onClick: () => navigate({ search: searchFor(tabSlug(t)) }) }))}
        />
      </nav>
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
