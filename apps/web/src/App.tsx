import { lazy, Suspense, useEffect, type ComponentType } from 'react';
import { Routes, Route, Navigate, Link, useLocation, useNavigate } from 'react-router-dom';
import { installUnsavedGuard } from './lib/unsavedChanges';
import { ProjectListPage } from './pages/ProjectListPage';
import { ProjectDetailPage } from './pages/ProjectDetailPage';
import { QuoteListPage } from './components/QuoteList';
import { useUnitStore } from './lib/units';
import { ConfirmHost } from './components/ConfirmDialog';
import { NetStatus } from './components/NetStatus';
import { useViewMode } from './stores/viewModeStore';
import { SlidePill } from './components/SlidePill';
import { Loading } from './components/Loading';
import { useEnter } from './lib/motion';
import { ImpellerMark } from './components/Impeller';
import { EngineeringTabs, RequestCount } from './components/EngineeringTabs';
import { useRequestsInReview } from './stores/salesRequestStore';
import { AppMenu } from './components/AppMenu';
import { GlobalSearch } from './components/GlobalSearch';
import { AuthGate, ConfirmEmailNotice, UserMenu } from './components/SignIn';
import { ErrorBoundary } from './components/ErrorBoundary';
import { useOpenProblems } from './components/ErrorsPanel';
import { TourPanel } from './components/Tour';

// Every screen but the project list loads when first opened; the pick-configure-quote path is fetched
// ahead while the browser is idle (`loadAhead`).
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
const mainPath = {
  selection: () => import('./pages/SelectionPage'),
  configurator: () => import('./pages/ConfiguratorPage'),
  dataSheet: () => import('./pages/DataSheetPage'),
  quote: () => import('./pages/QuotePage'),
};
function loadAhead() {
  // A file that does not arrive now is asked for again when its screen opens
  for (const load of Object.values(mainPath)) load().catch(() => {});
}
const SelectionPage = lazyPage(mainPath.selection, 'SelectionPage');
const ConfiguratorPage = lazyPage(mainPath.configurator, 'ConfiguratorPage');
const DataSheetPage = lazyPage(mainPath.dataSheet, 'DataSheetPage');
const QuotePage = lazyPage(mainPath.quote, 'QuotePage');
const OrderPackPage = lazyPage(() => import('./pages/OrderPackPage'), 'OrderPackPage');
const PublicQuotePage = lazyPage(() => import('./pages/PublicQuotePage'), 'PublicQuotePage');
const ProjectSummaryPage = lazyPage(() => import('./pages/ProjectSummaryPage'), 'ProjectSummaryPage');
const ScaleModelPage = lazyPage(() => import('./pages/ScaleModelPage'), 'ScaleModelPage');
const SimilarDesignsPage = lazyPage(() => import('./pages/SimilarDesignsPage'), 'SimilarDesignsPage');
const LifeCyclePage = lazyPage(() => import('./pages/LifeCyclePage'), 'LifeCyclePage');
const SystemPage = lazyPage(() => import('./pages/SystemPage'), 'SystemPage');
const TestPage = lazyPage(() => import('./pages/TestPage'), 'TestPage');
const BomPage = lazyPage(() => import('./pages/BomPage'), 'BomPage');
const GeometryDashboard = lazyPage(() => import('./pages/GeometryDashboard'), 'GeometryDashboard');
const ModelGeometryPage = lazyPage(() => import('./pages/ModelGeometryPage'), 'ModelGeometryPage');
const ImpellerDetailPage = lazyPage(() => import('./pages/ImpellerDetailPage'), 'ImpellerDetailPage');
const VoluteDetailPage = lazyPage(() => import('./pages/VoluteDetailPage'), 'VoluteDetailPage');
const SalesRequestsPage = lazyPage(() => import('./pages/SalesRequestsPage'), 'SalesRequestsPage');
const CorrelationsPage = lazyPage(() => import('./pages/CorrelationsPage'), 'CorrelationsPage');
const CatalogPage = lazyPage(() => import('./pages/CatalogPage'), 'CatalogPage');
const ModelSetupPage = lazyPage(() => import('./pages/ModelSetupPage'), 'ModelSetupPage');
const SettingsPage = lazyPage(() => import('./pages/SettingsPage'), 'SettingsPage');

function navClass(active: boolean) {
  return `relative px-3 py-2 sm:flex sm:h-[3.25rem] sm:items-center sm:px-5 sm:py-0 font-semibold ${active ? 'text-white' : 'text-ink hover:text-brand'}`;
}

export default function App() {
  // A customer link is opened without an account: no sign-in gate and no app header
  if (useLocation().pathname.startsWith('/q/')) {
    return (
      <ErrorBoundary resetKey="customer-link">
        <Suspense fallback={<Loading>Loading...</Loading>}>
          <Routes><Route path="/q/:token" element={<PublicQuotePage />} /></Routes>
        </Suspense>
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
  useEffect(() => {
    const timer = setTimeout(loadAhead, 2500);
    return () => clearTimeout(timer);
  }, []);
  const path = location.pathname;
  const page = useEnter<HTMLDivElement>(path);
  const isEngineering = path.startsWith('/geometry') || path.startsWith('/special-requests');
  const isCatalog = path.startsWith('/catalog');
  const isQuotes = path.startsWith('/quotes') || path.startsWith('/orders');
  const isSettings = path.startsWith('/settings');
  const isProjects = !isEngineering && !isCatalog && !isQuotes && !isSettings;
  const { system, setSystem } = useUnitStore();
  const mode = useViewMode(s => s.mode);
  const openProblems = useOpenProblems();
  // Full detail has the Engineering tab; in Simple it shows only while one of its pages is open
  const showEngineering = mode === 'engineering' || isEngineering;
  const inReview = useRequestsInReview(showEngineering, path);

  return (
    <div className="min-h-screen bg-white">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-3 focus:py-2 focus:rounded focus:bg-brand focus:text-white focus:text-sm"
      >
        Skip to content
      </a>
      <header className="print:hidden border-b-4 border-brand-dark bg-white pr-3 sm:pr-6 flex flex-wrap items-center gap-x-2 sm:gap-x-3">
        <Link to="/" className="mr-auto flex items-center gap-2 sm:gap-3 whitespace-nowrap text-base font-extrabold text-brand-dark sm:mr-6 sm:text-lg">
          <span className="flex h-12 w-12 sm:h-[3.25rem] sm:w-[3.25rem] items-center justify-center bg-marker"><ImpellerMark className="h-7 w-7 text-white" /></span>
          <span className="max-[379px]:sr-only">Magnum Opus</span>
        </Link>
        <nav aria-label="Main" className="max-sm:order-last max-sm:w-full relative flex text-sm sm:mr-auto max-sm:border-t max-sm:border-line">
          <SlidePill id="main" className="bg-brand-dark" />
          <Link to="/" aria-current={isProjects || undefined} className={navClass(isProjects)}>Projects</Link>
          <Link to="/quotes" aria-current={isQuotes || undefined} className={navClass(isQuotes)}>Quotes</Link>
          <Link to="/catalog" aria-current={isCatalog || undefined} className={navClass(isCatalog)}>Catalog</Link>
          {showEngineering && (
            <Link to={inReview > 0 ? '/special-requests' : '/geometry'} aria-current={isEngineering || undefined} className={navClass(isEngineering)}>
              Engineering{inReview > 0 && <RequestCount n={inReview} />}
            </Link>
          )}
        </nav>
        <span className="max-sm:ml-auto flex"><GlobalSearch /></span>
        <div role="group" aria-label="Display units" className="relative flex shrink-0 rounded border border-line-strong overflow-hidden text-xs">
          <SlidePill id="units" className="bg-brand-dark" />
          {(['metric', 'us'] as const).map(u => (
            <button
              key={u}
              type="button"
              aria-pressed={system === u}
              onClick={() => setSystem(u)}
              title={u === 'metric' ? 'Metric: m³/h, m, kW, mm' : 'US customary: gpm, ft, hp, in'}
              className={`relative px-2.5 py-1.5 font-medium ${system === u ? 'text-white' : 'text-ink-soft hover:text-ink'}`}
            >
              {u === 'metric' ? 'SI' : 'US'}
            </button>
          ))}
        </div>
        <AppMenu openProblems={openProblems} />
        <UserMenu />
      </header>
      <ConfirmEmailNotice />
      <main id="main" tabIndex={-1} className="outline-none max-w-[1600px] mx-auto px-3 sm:px-6 py-4 sm:py-6 print:p-0 print:max-w-none">
        {isEngineering && <EngineeringTabs path={path} inReview={inReview} />}
        <div ref={page}>
        <ErrorBoundary resetKey={path}>
        <Suspense fallback={<Loading>Loading...</Loading>}>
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
          <Route path="/special-requests" element={<SalesRequestsPage />} />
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
        </div>
      </main>
      <TourPanel />
      <ConfirmHost />
      <NetStatus />
    </div>
  );
}
