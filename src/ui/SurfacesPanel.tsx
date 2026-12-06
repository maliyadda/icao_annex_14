import { useEffect, useState } from 'react';
import type { OLSModel, SurfaceType } from '../engine/surfaces';
import { SURFACE_LABEL, SURFACE_ORDER } from '../engine/surfaces';
import { parseCoord } from '../engine/geo';
import { demElevation, DEM_DEFAULT_VACC } from '../engine/dem';
import { maxAllowableHeight } from '../engine/tolerance';
import { fmt, type ViewSettings } from '../settings';

interface Props {
  model: OLSModel;
  settings: ViewSettings;
  setSettings: (s: ViewSettings) => void;
  pick: { lat: number; lon: number } | null;
  setPick: (p: { lat: number; lon: number }) => void;
}

export default function SurfacesPanel({ model, settings, setSettings, pick, setPick }: Props) {
  const present = new Set(model.surfaces.map((s) => s.type));
  const [dem, setDem] = useState<number | null | 'loading'>(null);
  const [latIn, setLatIn] = useState('');
  const [lonIn, setLonIn] = useState('');

  useEffect(() => {
    if (!pick) return;
    setDem('loading');
    let live = true;
    demElevation(pick.lat, pick.lon).then((v) => live && setDem(v));
    return () => { live = false; };
  }, [pick]);

  const ev = pick ? model.evaluate(pick) : null;
  const ground = typeof dem === 'number' ? dem : null;
  const mah = ev && ground !== null ? maxAllowableHeight(ev, ground, { vAccGround: DEM_DEFAULT_VACC, vAccHeight: 0, hAcc: 5, margin: 0 }) : null;

  const set = (patch: Partial<ViewSettings>) => setSettings({ ...settings, ...patch });

  return (
    <div className="panel-body">
      <section>
        <h3>View</h3>
        <div className="row">
          <div className="seg">
            <button className={settings.view === '2d' ? 'on' : ''} onClick={() => set({ view: '2d' })}>2D</button>
            <button className={settings.view === '3d' ? 'on' : ''} onClick={() => set({ view: '3d' })}>3D</button>
          </div>
          <div className="seg">
            <button className={settings.basemap === 'osm' ? 'on' : ''} onClick={() => set({ basemap: 'osm' })}>Map</button>
            <button className={settings.basemap === 'sat' ? 'on' : ''} onClick={() => set({ basemap: 'sat' })}>Satellite</button>
          </div>
        </div>
        <label className="slider">Transparency
          <input type="range" min={0.1} max={0.9} step={0.05} value={settings.opacity} onChange={(e) => set({ opacity: +e.target.value })} />
        </label>
        {settings.view === '3d' && (
          <label className="slider">Vertical exaggeration ×{settings.exaggeration}
            <input type="range" min={1} max={10} step={1} value={settings.exaggeration} onChange={(e) => set({ exaggeration: +e.target.value })} />
          </label>
        )}
      </section>

      <section>
        <h3>Surfaces</h3>
        <ul className="legend">
          {SURFACE_ORDER.slice().reverse().filter((t) => present.has(t)).map((t: SurfaceType) => (
            <li key={t}>
              <input type="checkbox" checked={settings.visible[t]} onChange={(e) => set({ visible: { ...settings.visible, [t]: e.target.checked } })} />
              <input type="color" value={settings.colors[t]} onChange={(e) => set({ colors: { ...settings.colors, [t]: e.target.value } })} />
              <span>{SURFACE_LABEL[t]}</span>
            </li>
          ))}
        </ul>
        <p className="muted">Inner horizontal {fmt(model.ihElev)} m · conical top {fmt(model.conicalTopElev)} m · outer radius {fmt(model.outerRadius / 1000, 1)} km</p>
      </section>

      <section>
        <h3>Point check</h3>
        <p className="muted">Tap the map, or type coordinates (decimal or AIP format like 071009.08N).</p>
        <div className="row">
          <input placeholder="Latitude" value={latIn} onChange={(e) => setLatIn(e.target.value)} />
          <input placeholder="Longitude" value={lonIn} onChange={(e) => setLonIn(e.target.value)} />
          <button onClick={() => {
            const lat = parseCoord(latIn, false), lon = parseCoord(lonIn, true);
            if (isFinite(lat) && isFinite(lon)) setPick({ lat, lon });
          }}>Check</button>
        </div>
        {pick && ev && (
          <div className="result">
            <div className="kv"><span>Position</span><b>{pick.lat.toFixed(6)}, {pick.lon.toFixed(6)}</b></div>
            <div className="kv"><span>Inside OLS</span><b className={ev.inside ? 'yes' : 'no'}>{ev.inside ? 'YES' : 'NO'}</b></div>
            {ev.governing && <>
              <div className="kv"><span>Governing surface</span><b>{ev.governing.label}</b></div>
              <div className="kv"><span>Surface elevation</span><b>{fmt(ev.governing.elev, 2)} m MSL</b></div>
            </>}
            <div className="kv"><span>Ground (terrain model)</span><b>{dem === 'loading' ? '…' : dem === null ? 'unavailable' : `${fmt(dem, 1)} m ±${DEM_DEFAULT_VACC}`}</b></div>
            {mah && mah.height !== null && (
              <div className="big">Max object height here: <b>{mah.height < 0 ? '0 (terrain at/above surface)' : `${fmt(mah.height, 1)} m`}</b>
                <small>surface − ground − tolerance {fmt(mah.tol, 1)} m</small></div>
            )}
            {ev.hits.length > 1 && (
              <details><summary>All surfaces at this point ({ev.hits.length})</summary>
                <table className="tbl"><tbody>
                  {ev.hits.map((h) => <tr key={h.id}><td>{h.label}</td><td className="num">{fmt(h.elev, 2)} m</td></tr>)}
                </tbody></table>
              </details>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
