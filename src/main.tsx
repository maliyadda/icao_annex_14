import { createRoot } from 'react-dom/client';
import 'maplibre-gl/dist/maplibre-gl.css';
import './styles.css';
import App from './App';
import { registerSW } from 'virtual:pwa-register';

// Offline cache only for web hosting (http/https); the desktop app ships its files locally.
if (/^https?:$/.test(location.protocol)) registerSW({ immediate: true });
createRoot(document.getElementById('root')!).render(<App />);
