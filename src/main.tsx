import { StrictMode, lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/fonts';
import './styles/base.css';
import './styles/render.css';
import { useLocation, parseRoute } from './router';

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
      {route.name === 'test' ? <TestPage /> : <App route={route} />}
    </Suspense>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><Root /></StrictMode>);
