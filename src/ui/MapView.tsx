import { useEffect, useMemo, useRef } from 'react';
import * as maplibregl from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';

maplibregl.setWorkerUrl(workerUrl);
import { MapboxOverlay } from '@deck.gl/mapbox';
import { SolidPolygonLayer, PathLayer, ScatterplotLayer, LineLayer } from '@deck.gl/layers';
import type { OLSModel, SurfaceType } from '../engine/surfaces';
import { SURFACE_ORDER } from '../engine/surfaces';
import { hexToRgb, VERDICT_COLOR, type ViewSettings } from '../settings';

export interface MapObstacle { id: string; lat: number; lon: number; ground: number | null; top: number; verdict: string }
export interface MapMarker { lat: number; lon: number; accuracy?: number; kind: 'gps' | 'pick' }

interface Props {
  model: OLSModel;
  settings: ViewSettings;
  obstacles: MapObstacle[];
  markers: MapMarker[];
  onPick: (lat: number, lon: number) => void;
  flyTo?: { lat: number; lon: number; n: number } | null;
}

const STYLE = (basemap: 'osm' | 'sat'): maplibregl.StyleSpecification => ({
  version: 8,
  sources: {
    osm: {
      type: 'raster', tileSize: 256, maxzoom: 19,
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      attribution: '© OpenStreetMap contributors',
    },
    sat: {
      type: 'raster', tileSize: 256, maxzoom: 19,
      tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
      attribution: 'Imagery © Esri, Maxar, Earthstar Geographics',
    },
  },
  layers: [{ id: 'base', type: 'raster', source: basemap }],
});

interface PolyDatum { type: SurfaceType; path: [number, number, number][] }

export default function MapView({ model, settings, obstacles, markers, onPick, flyTo }: Props) {
  const div = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const overlay = useRef<MapboxOverlay | null>(null);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;

  // Surfaces converted to lon/lat once per model
  const polys = useMemo(() => {
    const out: PolyDatum[] = [];
    for (const s of model.surfaces) {
      for (const ring of s.polys) {
        out.push({
          type: s.type,
          path: ring.map(([e, n, z]) => {
            const ll = model.frame.toLatLon([e, n]);
            return [ll.lon, ll.lat, z];
          }),
        });
      }
    }
    return out;
  }, [model]);

  const runwayPaths = useMemo(() => model.ad.runways.map((r) => ({
    path: [[r.ends[0].thr.lon, r.ends[0].thr.lat], [r.ends[1].thr.lon, r.ends[1].thr.lat]] as [number, number][],
    width: r.width,
  })), [model]);

  // Create map once
  useEffect(() => {
    const m = new maplibregl.Map({
      container: div.current!,
      style: STYLE(settings.basemap),
      center: [model.ad.arp.lon, model.ad.arp.lat],
      zoom: 11,
      maxPitch: 80,
      attributionControl: { compact: true },
    });
    m.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-left');
    m.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');
    const ov = new MapboxOverlay({ interleaved: false, layers: [] });
    m.addControl(ov as unknown as maplibregl.IControl);
    m.on('click', (e: maplibregl.MapMouseEvent) => pickRef.current(e.lngLat.lat, e.lngLat.lng));
    map.current = m;
    overlay.current = ov;
    (window as any).__olsMap = m;
    return () => { m.remove(); map.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Basemap switch
  useEffect(() => { map.current?.setStyle(STYLE(settings.basemap)); }, [settings.basemap]);

  // Fit to aerodrome
  useEffect(() => {
    const m = map.current; if (!m) return;
    let w = 180, s = 90, e = -180, n = -90;
    for (const p of polys) {
      if (p.type !== 'conical') continue;
      for (const [x, y] of p.path) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
    }
    if (w < e) m.fitBounds([[w, s], [e, n]], { padding: 10, duration: 0 });
  }, [model, polys]);

  // 2D / 3D
  useEffect(() => {
    const m = map.current; if (!m) return;
    m.easeTo({ pitch: settings.view === '3d' ? 60 : 0, bearing: settings.view === '3d' ? m.getBearing() || -20 : 0, duration: 600 });
  }, [settings.view]);

  useEffect(() => {
    if (flyTo && map.current) map.current.flyTo({ center: [flyTo.lon, flyTo.lat], zoom: Math.max(map.current.getZoom(), 14) });
  }, [flyTo]);

  // Deck layers
  useEffect(() => {
    const ov = overlay.current; if (!ov) return;
    const is3d = settings.view === '3d';
    const ex = settings.exaggeration;
    const zf = (z: number) => (is3d ? z * ex : 0);
    const alpha = Math.round(settings.opacity * 255);
    const layers: any[] = [];
    for (const type of SURFACE_ORDER) {
      if (!settings.visible[type]) continue;
      const data = polys.filter((p) => p.type === type);
      if (!data.length) continue;
      const c = hexToRgb(settings.colors[type]);
      layers.push(new SolidPolygonLayer<PolyDatum>({
        id: `s-${type}`, data, _full3d: true, extruded: false,
        getPolygon: (d) => d.path.map(([x, y, z]) => [x, y, zf(z)] as [number, number, number]) as any,
        getFillColor: [c[0], c[1], c[2], alpha],
        updateTriggers: { getPolygon: [is3d, ex] },
        parameters: { depthWriteEnabled: false } as any,
      }));
      if (type !== 'conical') layers.push(new PathLayer<PolyDatum>({
        id: `o-${type}`, data,
        getPath: (d) => [...d.path, d.path[0]].map(([x, y, z]) => [x, y, zf(z)] as [number, number, number]) as any,
        getColor: [Math.round(c[0] * 0.6), Math.round(c[1] * 0.6), Math.round(c[2] * 0.6), 200],
        getWidth: 1, widthUnits: 'pixels',
        updateTriggers: { getPath: [is3d, ex] },
      }));
    }
    layers.push(new PathLayer({
      id: 'runways', data: runwayPaths, getPath: (d: any) => d.path, getWidth: (d: any) => d.width,
      widthUnits: 'meters', widthMinPixels: 3, getColor: [40, 40, 40, 255],
    }));
    if (obstacles.length) {
      if (is3d) {
        layers.push(new LineLayer<MapObstacle>({
          id: 'obs-sticks', data: obstacles,
          getSourcePosition: (d) => [d.lon, d.lat, zf(d.ground ?? 0)],
          getTargetPosition: (d) => [d.lon, d.lat, zf(d.top)],
          getColor: (d) => [...(VERDICT_COLOR[d.verdict] ?? VERDICT_COLOR.pending), 255] as any,
          getWidth: 3,
          updateTriggers: { getSourcePosition: [ex], getTargetPosition: [ex] },
        }));
      }
      layers.push(new ScatterplotLayer<MapObstacle>({
        id: 'obs-pts', data: obstacles, pickable: true,
        getPosition: (d) => [d.lon, d.lat, zf(d.top)],
        getFillColor: (d) => [...(VERDICT_COLOR[d.verdict] ?? VERDICT_COLOR.pending), 230] as any,
        getLineColor: [255, 255, 255, 255], stroked: true, lineWidthMinPixels: 1,
        radiusUnits: 'pixels', getRadius: 5,
        updateTriggers: { getPosition: [is3d, ex] },
      }));
    }
    if (markers.length) {
      layers.push(new ScatterplotLayer<MapMarker>({
        id: 'acc', data: markers.filter((m) => m.accuracy),
        getPosition: (d) => [d.lon, d.lat], getRadius: (d) => d.accuracy ?? 0, radiusUnits: 'meters',
        getFillColor: [30, 136, 229, 40], getLineColor: [30, 136, 229, 200], stroked: true, lineWidthMinPixels: 1,
      }));
      layers.push(new ScatterplotLayer<MapMarker>({
        id: 'markers', data: markers,
        getPosition: (d) => [d.lon, d.lat], radiusUnits: 'pixels', getRadius: 7,
        getFillColor: (d) => (d.kind === 'gps' ? [30, 136, 229, 255] : [0, 0, 0, 255]),
        getLineColor: [255, 255, 255, 255], stroked: true, lineWidthMinPixels: 2,
      }));
    }
    ov.setProps({ layers });
  }, [polys, runwayPaths, settings, obstacles, markers]);

  return <div ref={div} className="map" />;
}
