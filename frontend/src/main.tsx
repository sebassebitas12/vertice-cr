import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { triggerChunkReloadOnce } from './utils/lazyWithRetry';

window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  triggerChunkReloadOnce();
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
