import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import AudioPage from './components/audio/AudioPage';

const root = document.getElementById('root');
if (!root) throw new Error('Root element #root not found.');

// Minimal path-based routing (no router lib). Vite's dev server already serves
// index.html for unknown routes (appType: 'spa'), so /audio resolves on refresh.
const isAudioRoute = window.location.pathname.replace(/\/+$/, '') === '/audio';

createRoot(root).render(
  <StrictMode>{isAudioRoute ? <AudioPage /> : <App />}</StrictMode>,
);
