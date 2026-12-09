import { lazy, Suspense, useEffect, type ComponentType } from 'react';
import { Routes, Route, Navigate, Link, useLocation, useNavigate } from 'react-router-dom';
import { installUnsavedGuard } from './lib/unsavedChanges';
import { QuotePage } from './pages/QuotePage';
import { OrderPackPage } from './pages/OrderPackPage';
import { SpecialRequestsPage } from './components/SpecialRequests';
import { PublicQuotePage } from './pages/PublicQuotePage';
import { ProjectListPage } from './pages/ProjectListPage';
import { ProjectDetailPage } from './pages/ProjectDetailPage';
import { SelectionPage } from './pages/SelectionPage';
import { ConfiguratorPage } from './pages/ConfiguratorPage';
import { DataSheetPage } from './pages/DataSheetPage';
import { QuoteListPage } from './components/QuoteList';
import { ProjectSummaryPage } from './pages/ProjectSummaryPage';
import { useUnitStore } from './lib/units';
import { ScaleModelPage } from './pages/ScaleModelPage';
import { SimilarDesignsPage } from './pages/SimilarDesignsPage';
import { ConfirmHost } from './components/ConfirmDialog';
import { NetStatus } from './components/NetStatus';
import { useViewMode, hasChosenViewMode } from './stores/viewModeStore';
import { useAuth } from './lib/auth';
import { GlobalSearch } from './components/GlobalSearch';
import { AuthGate, UserMenu } from './components/SignIn';
import { ErrorBoundary } from './components/ErrorBoundary';
import { useOpenProblems } from './components/ErrorsPanel';
import { TourPanel } from './components/Tour';

// Screens off the main pick-configure-print path load when first opened.
// After a new release the old page may ask for a file that is gone; reload once to pick up the new one.
function lazyPage<K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) {
  return lazy(async () => {
    try {
      const m = await load();
      sessionStorage.removeItem('magnum-opus.reloaded');
      return { default: m[name] };
    } catch (e) {
      if (!sessionStorage.getItem('magnum-opus.reloaded')) {
        sessionStorage.setItem('magnum-opus.reloaded', '1');
        window.location.reload();
        return new Promise<never>(() => {});
      }
      throw e;
    }
  });
}
const LifeCyclePage = lazyPage(() => import('./pages/LifeCyclePage'), 'LifeCyclePage');
const SystemPage = lazyPage(() => import('./pages/SystemPage'), 'SystemPage');
const TestPage = lazyPage(() => import('./pages/TestPage'), 'TestPage');
const BomPage = lazyPage(() => import('./pages/BomPage'), 'BomPage');
const GeometryDashboard = lazyPage(() => import('./pages/GeometryDashboard'), 'GeometryDashboard');
const ModelGeometryPage = lazyPage(() => import('./pages/ModelGeometryPage'), 'ModelGeometryPage');
const ImpellerDetailPage = lazyPage(() => import('./pages/ImpellerDetailPage'), 'ImpellerDetailPage');
const VoluteDetailPage = lazyPage(() => import('./pages/VoluteDetailPage'), 'VoluteDetailPage');
const CorrelationsPage = lazyPage(() => import('./pages/CorrelationsPage'), 'CorrelationsPage');
const CatalogPage = lazyPage(() => import('./pages/CatalogPage'), 'CatalogPage');
const ModelSetupPage = lazyPage(() => import('./pages/ModelSetupPage'), 'ModelSetupPage');
const SettingsPage = lazyPage(() => import('./pages/SettingsPage'), 'SettingsPage');

function navClass(active: boolean) {
  return `px-2 py-1 rounded ${active ? 'text-zinc-100 bg-zinc-800' : 'text-zinc-400 hover:text-zinc-200'}`;
}

export default function App() {
  // A customer link is opened without an account: no sign-in gate and no app header
  if (useLocation().pathname.startsWith('/q/')) {
    return (
      <ErrorBoundary resetKey="customer-link">
        <Routes><Route path="/q/:token" element={<PublicQuotePage />} /></Routes>
      </ErrorBoundary>
    );
  }
  return <AuthGate><Shell /></AuthGate>;
}

function Shell() {
  const location = useLocation();
  const navigate = useNavigate();
  // Ask before a link or closing the tab throws away typed work
  useEffect(() => installUnsavedGuard(navigate), [navigate]);
  const path = location.pathname;
  const isGeometry = path.startsWith('/geometry');
  const isCatalog = path.startsWith('/catalog');
  const isQuotes = path.startsWith('/quotes') || path.startsWith('/special-requests') || path.startsWith('/orders');
  const isSettings = path.startsWith('/settings');
  const isProjects = !isGeometry && !isCatalog && !isQuotes && !isSettings;
  const { system, setSystem } = useUnitStore();
  const { mode, setMode } = useViewMode();
  // A sales sign-in starts in the Sales view; the switch still works and the choice is remembered.
  const { role } = useAuth();
  const openProblems = useOpenProblems();
  useEffect(() => { if (role === 'sales' && !hasChosenViewMode()) setMode('sales'); }, [role, setMode]);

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
          <Link to="/settings" state={openProblems ? { section: 'problems' } : undefined} className={`${navClass(isSettings)} whitespace-nowrap`}>
            Settings
            {openProblems > 0 && (
              <span title={`${openProblems} open ${openProblems === 1 ? 'problem' : 'problems'} on the live site`} className="ml-1.5 inline-block rounded-full bg-amber-500/20 px-1.5 text-[11px] text-amber-300">
                {openProblems}<span className="sr-only"> open {openProblems === 1 ? 'problem' : 'problems'}</span>
              </span>
            )}
          </Link>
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
        <ErrorBoundary resetKey={path}>
        <Suspense fallback={<p className="text-sm text-zinc-500" role="status">Loading...</p>}>
        <Routes>
          <Route path="/" element={<ProjectListPage />} />
          <Route path="/projects/:projectId" element={<ProjectDetailPage />} />
          <Route path="/projects/:projectId/select" element={<SelectionPage />} />
          <Route path="/projects/:projectId/summary" element={<ProjectSummaryPage />} />
          <Route path="/projects/:projectId/configure/:configId" element={<ConfiguratorPage />} />
          <Route path="/projects/:projectId/configure/:configId/datasheet" element={<DataSheetPage />} />
          <Route path="/projects/:projectId/configure/:configId/system" element={<SystemPage />} />
          <Route path="/projects/:projectId/configure/:configId/test" element={<TestPage />} />
          <Route path="/projects/:projectId/configure/:configId/bom" element={<BomPage />} />
          <Route path="/projects/:projectId/configure/:configId/life-cycle" element={<LifeCyclePage />} />
          <Route path="/quotes" element={<QuoteListPage />} />
          <Route path="/quotes/:quoteId" element={<QuotePage />} />
          <Route path="/orders/:orderId" element={<OrderPackPage />} />
          <Route path="/special-requests" element={<SpecialRequestsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/catalog" element={<CatalogPage />} />
          <Route path="/catalog/models/:modelId" element={<ModelSetupPage />} />
          <Route path="/geometry" element={<GeometryDashboard />} />
          <Route path="/geometry/models/:modelId" element={<ModelGeometryPage />} />
          <Route path="/geometry/models/:modelId/scale" element={<ScaleModelPage />} />
          <Route path="/geometry/impellers/:impellerId" element={<ImpellerDetailPage />} />
          <Route path="/geometry/volutes/:voluteId" element={<VoluteDetailPage />} />
          <Route path="/geometry/correlations" element={<CorrelationsPage />} />
          <Route path="/geometry/similar" element={<SimilarDesignsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </Suspense>
        </ErrorBoundary>
      </main>
      <TourPanel />
      <ConfirmHost />
      <NetStatus />
    </div>
  );
}
