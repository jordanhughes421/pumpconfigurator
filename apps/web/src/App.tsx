import { Routes, Route, Navigate, Link, useLocation } from 'react-router-dom';
import { ProjectListPage } from './pages/ProjectListPage';
import { ProjectDetailPage } from './pages/ProjectDetailPage';
import { SelectionPage } from './pages/SelectionPage';
import { ConfiguratorPage } from './pages/ConfiguratorPage';
import { GeometryDashboard } from './pages/GeometryDashboard';
import { ModelGeometryPage } from './pages/ModelGeometryPage';
import { ImpellerDetailPage } from './pages/ImpellerDetailPage';
import { VoluteDetailPage } from './pages/VoluteDetailPage';
import { CorrelationsPage } from './pages/CorrelationsPage';
import { CatalogPage } from './pages/CatalogPage';

function navClass(active: boolean) {
  return `px-2 py-1 rounded ${active ? 'text-zinc-100 bg-zinc-800' : 'text-zinc-400 hover:text-zinc-200'}`;
}

export default function App() {
  const location = useLocation();
  const path = location.pathname;
  const isGeometry = path.startsWith('/geometry');
  const isCatalog = path.startsWith('/catalog');
  const isProjects = !isGeometry && !isCatalog;

  return (
    <div className="min-h-screen bg-zinc-950">
      <header className="border-b border-zinc-800 bg-zinc-900 px-3 sm:px-6 py-3 flex items-center gap-2 sm:gap-4">
        <Link to="/" className="text-base sm:text-lg font-semibold text-zinc-100 tracking-tight whitespace-nowrap hover:text-white">
          Magnum Opus
        </Link>
        <span className="hidden md:inline text-xs text-zinc-500 font-mono">Pump Configurator</span>
        <nav className="ml-auto flex gap-1 sm:gap-3 text-sm">
          <Link to="/" className={navClass(isProjects)}>Projects</Link>
          <Link to="/catalog" className={navClass(isCatalog)}>Catalog</Link>
          <Link to="/geometry" className={navClass(isGeometry)}>Geometry</Link>
        </nav>
      </header>
      <main className="max-w-[1600px] mx-auto px-3 sm:px-6 py-4 sm:py-6">
        <Routes>
          <Route path="/" element={<ProjectListPage />} />
          <Route path="/projects/:projectId" element={<ProjectDetailPage />} />
          <Route path="/projects/:projectId/select" element={<SelectionPage />} />
          <Route path="/projects/:projectId/configure/:configId" element={<ConfiguratorPage />} />
          <Route path="/catalog" element={<CatalogPage />} />
          <Route path="/geometry" element={<GeometryDashboard />} />
          <Route path="/geometry/models/:modelId" element={<ModelGeometryPage />} />
          <Route path="/geometry/impellers/:impellerId" element={<ImpellerDetailPage />} />
          <Route path="/geometry/volutes/:voluteId" element={<VoluteDetailPage />} />
          <Route path="/geometry/correlations" element={<CorrelationsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}
