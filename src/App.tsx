import { useEffect, useMemo, useState } from 'react';
import data from './data/aerodromes.json';
import { aerodromesFromJson, type AerodromeInput } from './engine/model';
import { OLSModel } from './engine/surfaces';
import type { ObstacleResult } from './engine/obstacles';
import MapView, { type MapMarker, type MapObstacle } from './ui/MapView';
import SurfacesPanel from './ui/SurfacesPanel';
import ObstaclesPanel from './ui/ObstaclesPanel';
import FieldPanel, { type Fix } from './ui/FieldPanel';
import DataPanel from './ui/DataPanel';
import { defaultView, loadLS, saveLS, useIsPhone, type ViewSettings } from './settings';

type Tab = 'surfaces' | 'obstacles' | 'field' | 'data';
const AIP = () => aerodromesFromJson(data);

export default function App() {
  const phone = useIsPhone();
  const [ads, setAds] = useState<AerodromeInput[]>(() => loadLS('ols.aerodromes.v1', AIP()));
  const [icao, setIcao] = useState<string>(() => loadLS('ols.icao', 'VCBI'));
  const [tab, setTab] = useState<Tab>(phone ? 'field' : 'surfaces');
  const [view, setView] = useState<ViewSettings>(() => ({ ...defaultView(), ...loadLS('ols.view', {}) }));
  const [pick, setPick] = useState<{ lat: number; lon: number } | null>(null);
  const [fix, setFix] = useState<Fix | null>(null);
  const [results, setResults] = useState<ObstacleResult[]>([]);
  const [flyTo, setFlyTo] = useState<{ lat: number; lon: number; n: number } | null>(null);

  useEffect(() => saveLS('ols.aerodromes.v1', ads), [ads]);
  useEffect(() => saveLS('ols.icao', icao), [icao]);
  useEffect(() => saveLS('ols.view', view), [view]);

  const ad = ads.find((a) => a.icao === icao) ?? ads[0];
  const model = useMemo(() => new OLSModel(ad), [ad]);
  useEffect(() => { setResults([]); setPick(null); }, [icao]);

  const obstacles: MapObstacle[] = useMemo(() => results
    .filter((r) => r.verdict !== 'outside' && r.topUsed !== null)
    .slice(0, 50000)
    .map((r) => ({ id: r.id, lat: r.lat, lon: r.lon, ground: r.ground, top: r.topUsed!, verdict: r.verdict })), [results]);

  const markers: MapMarker[] = [];
  if (pick) markers.push({ ...pick, kind: 'pick' });
  if (fix) markers.push({ lat: fix.lat, lon: fix.lon, accuracy: fix.acc, kind: 'gps' });

  return (
    <div className="app">
      <header>
        <div className="brand">OLS Analyzer v{__APP_VERSION__}-AFPD Unit <small>ICAO Annex 14 · 8th ed.</small></div>
        <select value={icao} onChange={(e) => setIcao(e.target.value)} aria-label="Aerodrome">
          {ads.map((a) => <option key={a.icao} value={a.icao}>{a.icao} – {a.name.split(/[/(]/)[0].trim()}</option>)}
        </select>
      </header>
      <main>
        <MapView model={model} settings={view} obstacles={obstacles} markers={markers} flyTo={flyTo}
          onPick={(lat, lon) => setPick({ lat, lon })} />
        <aside>
          <nav className="tabs">
            <button className={tab === 'surfaces' ? 'on' : ''} onClick={() => setTab('surfaces')}>Surfaces</button>
            <button className={tab === 'obstacles' ? 'on' : ''} onClick={() => setTab('obstacles')}>Obstacles</button>
            <button className={tab === 'field' ? 'on' : ''} onClick={() => setTab('field')}>Field GPS</button>
            <button className={tab === 'data' ? 'on' : ''} onClick={() => setTab('data')}>Data</button>
          </nav>
          {tab === 'surfaces' && <SurfacesPanel model={model} settings={view} setSettings={setView} pick={pick} setPick={(p) => { setPick(p); setFlyTo({ ...p, n: Date.now() }); }} />}
          {tab === 'obstacles' && <ObstaclesPanel model={model} results={results} setResults={setResults} onFocus={(lat, lon) => { setPick({ lat, lon }); setFlyTo({ lat, lon, n: Date.now() }); }} />}
          {tab === 'field' && <FieldPanel model={model} fix={fix} setFix={(f) => { if (f && (!fix || f.simulated)) setFlyTo({ lat: f.lat, lon: f.lon, n: f.t }); setFix(f); }} pick={pick} />}
          {tab === 'data' && <DataPanel ad={ad} all={ads} update={(n) => setAds(ads.map((a) => (a.icao === n.icao ? n : a)))} replaceAll={setAds} reset={() => setAds(AIP())} />}
          <footer className="muted"><b>Developed by AFPD Unit-BIA 2026</b> · OLS Analyzer v{__APP_VERSION__}<br />Decision-support tool. Official assessments need surveyed data and approval by the appropriate authority.</footer>
        </aside>
      </main>
    </div>
  );
}
