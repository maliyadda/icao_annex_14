import type { SurfaceType } from './engine/surfaces';

export type RGB = [number, number, number];

export const DEFAULT_COLORS: Record<SurfaceType, string> = {
  approach: '#1e88e5',
  innerApproach: '#0d2c8c',
  transitional: '#fb8c00',
  innerTransitional: '#bf360c',
  innerHorizontal: '#43a047',
  conical: '#fdd835',
  balked: '#8e24aa',
  takeoff: '#00bcd4',
};

export interface ViewSettings {
  view: '2d' | '3d';
  basemap: 'osm' | 'sat';
  opacity: number;
  exaggeration: number;
  visible: Record<SurfaceType, boolean>;
  colors: Record<SurfaceType, string>;
}

export const defaultView = (): ViewSettings => ({
  view: '2d',
  basemap: 'osm',
  opacity: 0.35,
  exaggeration: 3,
  visible: Object.fromEntries(Object.keys(DEFAULT_COLORS).map((k) => [k, true])) as Record<SurfaceType, boolean>,
  colors: { ...DEFAULT_COLORS },
});

export function hexToRgb(h: string): RGB {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export const VERDICT_COLOR: Record<string, RGB> = {
  penetrates: [229, 57, 53],
  marginal: [255, 179, 0],
  clear: [67, 160, 71],
  outside: [120, 120, 120],
  pending: [90, 90, 200],
};

export const fmt = (v: number | null | undefined, d = 1) => (v === null || v === undefined || !isFinite(v) ? '–' : v.toFixed(d));

export function useIsPhone(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(max-width: 820px)').matches;
}

export function loadLS<T>(key: string, fallback: T): T {
  try {
    const s = localStorage.getItem(key);
    return s ? (JSON.parse(s) as T) : fallback;
  } catch {
    return fallback;
  }
}
export function saveLS(key: string, v: unknown) {
  try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* ignore */ }
}

export function downloadText(name: string, text: string, mime = 'text/csv') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: mime }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
