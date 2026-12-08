import { Routes, Route, Navigate, Link, useLocation } from 'react-router-dom';
import { ProjectListPage } from './pages/ProjectListPage';
import { ProjectDetailPage } from './pages/ProjectDetailPage';
import { SelectionPage } from './pages/SelectionPage';
import { ConfiguratorPage } from './pages/ConfiguratorPage';
import { DataSheetPage } from './pages/DataSheetPage';
import { LifeCyclePage } from './pages/LifeCyclePage';
import { QuotePage } from './pages/QuotePage';
import { QuoteListPage } from './components/QuoteList';
import { BomPage } from './pages/BomPage';
import { ProjectSummaryPage } from './pages/ProjectSummaryPage';
import { GeometryDashboard } from './pages/GeometryDashboard';
import { ModelGeometryPage } from './pages/ModelGeometryPage';
import { ImpellerDetailPage } from './pages/ImpellerDetailPage';
import { VoluteDetailPage } from './pages/VoluteDetailPage';
import { CorrelationsPage } from './pages/CorrelationsPage';
import { CatalogPage } from './pages/CatalogPage';
import { ModelSetupPage } from './pages/ModelSetupPage';
import { useUnitStore } from './lib/units';
import { ConfirmHost } from './components/ConfirmDialog';
import { NetStatus } from './components/NetStatus';
import { useViewMode } from './stores/viewModeStore';
import { GlobalSearch } from './components/GlobalSearch';
import { SettingsPage } from './pages/SettingsPage';
import { AuthGate, UserMenu } from './components/SignIn';

function navClass(active: boolean) {
  return `px-2 py-1 rounded ${active ? 'text-zinc-100 bg-zinc-800' : 'text-zinc-400 hover:text-zinc-200'}`;
}

export default function App() {
  return <AuthGate><Shell /></AuthGate>;
}

function Shell() {
  const location = useLocation();
  const path = location.pathname;
  const isGeometry = path.startsWith('/geometry');
  const isCatalog = path.startsWith('/catalog');
  const isQuotes = path.startsWith('/quotes');
  const isSettings = path.startsWith('/settings');
  const isProjects = !isGeometry && !isCatalog && !isQuotes && !isSettings;
  const { system, setSystem } = useUnitStore();
  const { mode, setMode } = useViewMode();

  return (
    <div className="min-h-screen bg-zinc-950 print:bg-white">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-3 focus:py-2 focus:rounded focus:bg-blue-600 focus:text-white focus:text-sm"
      >
        Skip to content
      </a>
      <header className="print:hidden border-b border-zinc-800 bg-zinc-900 px-3 sm:px-6 py-3 flex flex-wrap items-center gap-x-2 gap-y-2 sm:gap-x-4">
        <Link to="/" className="text-base sm:text-lg font-semibold text-zinc-100 tracking-tight whitespace-nowrap hover:text-white">
          Magnum Opus
        </Link>
        <span className="hidden md:inline text-xs text-zinc-500 font-mono">Pump Configurator</span>
        <nav aria-label="Main" className="max-sm:order-last max-sm:w-full sm:ml-auto flex gap-1 sm:gap-3 text-sm">
          <Link to="/" className={navClass(isProjects)}>Projects</Link>
          <Link to="/quotes" className={navClass(isQuotes)}>Quotes</Link>
          <Link to="/catalog" className={navClass(isCatalog)}>Catalog</Link>
          {(mode === 'engineering' || isGeometry) && <Link to="/geometry" className={navClass(isGeometry)}>Geometry</Link>}
          <Link to="/settings" className={navClass(isSettings)}>Settings</Link>
        </nav>
        <span className="max-sm:ml-auto flex"><GlobalSearch /></span>
        <div role="group" aria-label="View" className="flex shrink-0 rounded border border-zinc-700 overflow-hidden text-xs">
          {(['sales', 'engineering'] as const).map(m => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => setMode(m)}
              title={m === 'sales' ? 'Sales view: the guided path, with engineering detail folded away' : 'Engineering view: every check, curve tool and setting'}
              className={`px-2 py-1 ${mode === m ? 'bg-zinc-700 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'}`}
            >
              {m === 'sales' ? 'Sales' : <><span className="sm:hidden">Eng</span><span className="max-sm:hidden">Engineering</span></>}
            </button>
          ))}
        </div>
        <div role="group" aria-label="Display units" className="flex shrink-0 rounded border border-zinc-700 overflow-hidden text-xs">
          {(['metric', 'us'] as const).map(u => (
            <button
              key={u}
              type="button"
              aria-pressed={system === u}
              onClick={() => setSystem(u)}
              title={u === 'metric' ? 'Metric: m³/h, m, kW, mm' : 'US customary: gpm, ft, hp, in'}
              className={`px-2 py-1 ${system === u ? 'bg-zinc-700 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'}`}
            >
              {u === 'metric' ? 'SI' : 'US'}
            </button>
          ))}
        </div>
        <UserMenu />
      </header>
      <main id="main" tabIndex={-1} className="outline-none max-w-[1600px] mx-auto px-3 sm:px-6 py-4 sm:py-6 print:p-0 print:max-w-none">
        <Routes>
          <Route path="/" element={<ProjectListPage />} />
          <Route path="/projects/:projectId" element={<ProjectDetailPage />} />
          <Route path="/projects/:projectId/select" element={<SelectionPage />} />
          <Route path="/projects/:projectId/summary" element={<ProjectSummaryPage />} />
          <Route path="/projects/:projectId/configure/:configId" element={<ConfiguratorPage />} />
          <Route path="/projects/:projectId/configure/:configId/datasheet" element={<DataSheetPage />} />
          <Route path="/projects/:projectId/configure/:configId/bom" element={<BomPage />} />
          <Route path="/projects/:projectId/configure/:configId/life-cycle" element={<LifeCyclePage />} />
          <Route path="/quotes" element={<QuoteListPage />} />
          <Route path="/quotes/:quoteId" element={<QuotePage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/catalog" element={<CatalogPage />} />
          <Route path="/catalog/models/:modelId" element={<ModelSetupPage />} />
          <Route path="/geometry" element={<GeometryDashboard />} />
          <Route path="/geometry/models/:modelId" element={<ModelGeometryPage />} />
          <Route path="/geometry/impellers/:impellerId" element={<ImpellerDetailPage />} />
          <Route path="/geometry/volutes/:voluteId" element={<VoluteDetailPage />} />
          <Route path="/geometry/correlations" element={<CorrelationsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <ConfirmHost />
      <NetStatus />
    </div>
  );
}
