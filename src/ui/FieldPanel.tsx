import { useEffect, useRef, useState } from 'react';
import type { OLSModel } from '../engine/surfaces';
import { demElevation, DEM_DEFAULT_VACC } from '../engine/dem';
import { assess, maxAllowableHeight, VERDICT_LABEL } from '../engine/tolerance';
import { downloadText, fmt, loadLS, saveLS } from '../settings';

export interface Fix { lat: number; lon: number; acc: number; alt: number | null; altAcc: number | null; t: number; simulated?: boolean }

interface Props {
  model: OLSModel;
  fix: Fix | null;
  setFix: (f: Fix | null) => void;
  pick: { lat: number; lon: number } | null;
}

type AltRef = 'auto' | 'ellipsoid' | 'msl';
type GroundSrc = 'gps' | 'terrain' | 'manual';

const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

interface Saved { t: string; lat: number; lon: number; ground: number | null; surface: string | null; surfaceElev: number | null; maxHeight: number | null; inside: boolean }

export default function FieldPanel({ model, fix, setFix, pick }: Props) {
  const [watching, setWatching] = useState(false);
  const [err, setErr] = useState('');
  const watchId = useRef<number | null>(null);
  const [cfg, setCfg] = useState(() => loadLS('ols.field', {
    altRef: 'auto' as AltRef, antenna: 1.2, groundSrc: 'gps' as GroundSrc, manualGround: '', margin: 0, defaultAltAcc: 15,
  }));
  const [proposed, setProposed] = useState('');
  const [dem, setDem] = useState<number | null>(null);
  const [saved, setSaved] = useState<Saved[]>(() => loadLS('ols.saved', []));
  useEffect(() => saveLS('ols.field', cfg), [cfg]);
  useEffect(() => saveLS('ols.saved', saved), [saved]);

  const start = () => {
    setErr('');
    if (!('geolocation' in navigator)) { setErr('This device/browser has no GPS access.'); return; }
    watchId.current = navigator.geolocation.watchPosition(
      (p) => setFix({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, alt: p.coords.altitude, altAcc: p.coords.altitudeAccuracy, t: p.timestamp }),
      (e) => setErr(e.code === 1 ? 'Location permission denied. Allow location for this site in the browser settings.' : e.message),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 },
    );
    setWatching(true);
  };
  const stop = () => {
    if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
    watchId.current = null; setWatching(false);
  };
  useEffect(() => () => stop(), []);

  // Terrain model cross-check (rate-limited by position change)
  const lastDem = useRef('');
  useEffect(() => {
    if (!fix) return;
    const key = `${fix.lat.toFixed(4)},${fix.lon.toFixed(4)}`;
    if (key === lastDem.current) return;
    lastDem.current = key;
    demElevation(fix.lat, fix.lon).then(setDem);
  }, [fix]);

  const altRef: 'ellipsoid' | 'msl' = cfg.altRef === 'auto' ? (isIOS() ? 'msl' : 'ellipsoid') : cfg.altRef;
  const gpsMsl = fix?.alt != null ? (altRef === 'ellipsoid' ? fix.alt - model.ad.geoidUndulation : fix.alt) : null;
  const gpsGround = gpsMsl !== null ? gpsMsl - cfg.antenna : null;

  let ground: number | null = null, vAcc = 0, groundNote = '';
  if (cfg.groundSrc === 'gps') {
    if (gpsGround !== null) { ground = gpsGround; vAcc = fix?.altAcc ?? cfg.defaultAltAcc; groundNote = `GPS altitude (${altRef === 'ellipsoid' ? 'ellipsoid → MSL, N = ' + model.ad.geoidUndulation + ' m' : 'MSL'})`; }
    else if (dem !== null) { ground = dem; vAcc = DEM_DEFAULT_VACC; groundNote = 'GPS gave no altitude – using terrain model'; }
  } else if (cfg.groundSrc === 'terrain') {
    if (dem !== null) { ground = dem; vAcc = DEM_DEFAULT_VACC; groundNote = 'Terrain model'; }
  } else {
    const v = parseFloat(cfg.manualGround);
    if (isFinite(v)) { ground = v; vAcc = 0.5; groundNote = 'Entered manually'; }
  }

  const ev = fix ? model.evaluate(fix) : null;
  const tolIn = { vAccGround: vAcc, vAccHeight: 0, hAcc: fix?.acc ?? 0, margin: cfg.margin };
  const mah = ev && ground !== null ? maxAllowableHeight(ev, ground, tolIn) : null;
  const ph = parseFloat(proposed);
  const prop = ev && ground !== null && isFinite(ph) ? assess(ev, ground + ph, { ...tolIn, vAccHeight: 0.5 }) : null;

  const savePoint = () => {
    if (!fix || !ev) return;
    setSaved([...saved, { t: new Date().toISOString(), lat: fix.lat, lon: fix.lon, ground, surface: ev.governing?.label ?? null, surfaceElev: ev.governing?.elev ?? null, maxHeight: mah?.height ?? null, inside: ev.inside }]);
  };

  return (
    <div className="panel-body">
      <section>
        <h3>Field check (GPS)</h3>
        <div className="row">
          {!watching ? <button onClick={start}>Start GPS</button> : <button className="danger" onClick={stop}>Stop GPS</button>}
          <button className="secondary" disabled={!pick} title="Use the last point tapped on the map" onClick={() => { stop(); pick && setFix({ lat: pick.lat, lon: pick.lon, acc: 5, alt: null, altAcc: null, t: Date.now(), simulated: true }); }}>Use map point</button>
        </div>
        {err && <p className="warn">{err}</p>}
      </section>

      {fix && ev && (
        <section className={`fieldcard ${ev.inside ? (mah && mah.height !== null && mah.height < 0 ? 'bad' : 'in') : 'out'}`}>
          <div className="status">{ev.inside ? 'INSIDE OLS' : 'OUTSIDE OLS'}</div>
          {ev.governing ? (
            <>
              <div className="big">Max obstacle height: <b>{mah?.height == null ? '–' : mah.height < 0 ? '0 m (ground at/above surface)' : `${fmt(mah.height, 1)} m`}</b>
                {mah?.height != null && <small>above ground{mah.height >= 0 ? ` · ${fmt(mah.height / 0.3048, 0)} ft` : ` · ground is ${fmt(-mah.height, 1)} m too high once tolerance is included`} · tolerance {fmt(mah.tol, 1)} m</small>}</div>
              <div className="kv"><span>Governing surface</span><b>{ev.governing.label}</b></div>
              <div className="kv"><span>Surface elevation</span><b>{fmt(ev.governing.elev, 1)} m MSL</b></div>
            </>
          ) : <p>No obstacle limitation surface above this point.</p>}
          <div className="kv"><span>Ground elevation</span><b>{ground === null ? 'unknown' : `${fmt(ground, 1)} m ±${fmt(vAcc, 1)}`}</b></div>
          <div className="kv sub"><span>{groundNote}</span></div>
          <div className="kv"><span>Terrain model (check)</span><b>{dem === null ? '–' : `${fmt(dem, 1)} m`}</b></div>
          <div className="kv"><span>Position ±{fmt(fix.acc, 0)} m{fix.simulated ? ' (map point)' : ''}</span><b>{fix.lat.toFixed(6)}, {fix.lon.toFixed(6)}</b></div>
          {ev.governing && (
            <div className="row">
              <label className="grow">Proposed object height (m)
                <input inputMode="decimal" value={proposed} onChange={(e) => setProposed(e.target.value)} placeholder="e.g. 12" />
              </label>
            </div>
          )}
          {prop && (
            <div className={`verdict ${prop.verdict}`}>{VERDICT_LABEL[prop.verdict]} · clearance {fmt(prop.clearance, 1)} m ± {fmt(prop.tol, 1)}</div>
          )}
          <button className="secondary" onClick={savePoint}>Save this point</button>
        </section>
      )}

      <section>
        <h3>Settings</h3>
        <div className="grid2">
          <label>Ground elevation from
            <select value={cfg.groundSrc} onChange={(e) => setCfg({ ...cfg, groundSrc: e.target.value as GroundSrc })}>
              <option value="gps">Phone GPS altitude</option><option value="terrain">Terrain model</option><option value="manual">Enter manually</option>
            </select>
          </label>
          {cfg.groundSrc === 'manual' && <label>Ground elevation (m MSL)<input inputMode="decimal" value={cfg.manualGround} onChange={(e) => setCfg({ ...cfg, manualGround: e.target.value })} /></label>}
          {cfg.groundSrc === 'gps' && <>
            <label>GPS altitude reference
              <select value={cfg.altRef} onChange={(e) => setCfg({ ...cfg, altRef: e.target.value as AltRef })}>
                <option value="auto">Auto ({isIOS() ? 'iPhone: MSL' : 'Android: ellipsoid'})</option><option value="ellipsoid">Ellipsoid (WGS-84)</option><option value="msl">Mean sea level</option>
              </select>
            </label>
            <label>Phone height above ground (m)<input type="number" step="0.1" value={cfg.antenna} onChange={(e) => setCfg({ ...cfg, antenna: +e.target.value })} /></label>
            <label>Altitude accuracy if not reported (m)<input type="number" step="1" value={cfg.defaultAltAcc} onChange={(e) => setCfg({ ...cfg, defaultAltAcc: +e.target.value })} /></label>
          </>}
          <label>Safety margin (m)<input type="number" step="0.5" value={cfg.margin} onChange={(e) => setCfg({ ...cfg, margin: +e.target.value })} /></label>
        </div>
        <p className="muted">Phone GPS altitude is often ±5–20 m. The tolerance includes it, plus horizontal accuracy × surface slope and your safety margin.</p>
      </section>

      {saved.length > 0 && (
        <section>
          <h3>Saved points ({saved.length})</h3>
          <div className="row">
            <button className="secondary" onClick={() => downloadText(`ols_field_points_${model.ad.icao}.csv`,
              ['time,lat,lon,inside,ground_m,governing_surface,surface_elev_m,max_height_m',
                ...saved.map((s) => [s.t, s.lat.toFixed(7), s.lon.toFixed(7), s.inside, fmt(s.ground, 2), `"${s.surface ?? ''}"`, fmt(s.surfaceElev, 2), fmt(s.maxHeight, 2)].join(','))].join('\n'))}>Export CSV</button>
            <button className="secondary" onClick={() => setSaved([])}>Clear</button>
          </div>
        </section>
      )}
    </div>
  );
}
