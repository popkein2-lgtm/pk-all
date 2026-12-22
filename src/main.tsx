import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { getYouTubeThumbUrl } from './utils/originalVideoCatalog.ts';
import './index.css';

if (typeof window !== 'undefined') {
  window.addEventListener(
    'error',
    (event) => {
      const target = event.target;
      if (!(target instanceof HTMLImageElement)) return;
      if (target.dataset.pkFallbackApplied === '1') return;
      if (target.src && target.src.startsWith('data:')) return;
      target.dataset.pkFallbackApplied = '1';
      target.src = getYouTubeThumbUrl('QdBZY2fkU-0');
    },
    true
  );
}

createRoot(document.getElementById('root')!).render(<App />);
