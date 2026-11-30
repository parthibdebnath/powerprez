import { StrictMode, lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/fonts';
import './styles/base.css';
import './styles/render.css';
import { useLocation, parseRoute } from './router';
import { ErrorBoundary } from './ui/ErrorBoundary';

const App = lazy(() => import('./App'));
const TestPage = lazy(() => import('./TestPage'));

// Low-power heuristic: drop translucency blur on weak, CPU-rendered machines.
const nav = navigator as Navigator & { deviceMemory?: number };
if ((nav.deviceMemory && nav.deviceMemory <= 4) || (navigator.hardwareConcurrency || 8) <= 4 || matchMedia('(prefers-reduced-transparency: reduce)').matches) {
  document.documentElement.classList.add('reduce-effects');
}

function Root() {
  const loc = useLocation();
  const route = parseRoute(loc);
  return (
    <Suspense fallback={null}>
      <ErrorBoundary label="app">{route.name === 'test' ? <TestPage /> : <App route={route} />}</ErrorBoundary>
    </Suspense>
  );
}

// Offline support (production only; dev uses Vite's HMR server).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {}); });
}

createRoot(document.getElementById('root')!).render(<StrictMode><Root /></StrictMode>);
