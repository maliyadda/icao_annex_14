import { useMemo, useState } from 'react';
import Papa from 'papaparse';
import type { OLSModel } from '../engine/surfaces';
import {
  analyse, guessColumns, toRow, geojsonToRecords, resultsToCsv,
  type ColumnMap, type ObstacleResult, type ObstacleRow, type Units,
} from '../engine/obstacles';
import { demElevation, DEM_DEFAULT_VACC } from '../engine/dem';
import { VERDICT_LABEL } from '../engine/tolerance';
import { downloadText, fmt, useIsPhone } from '../settings';

interface Props {
  model: OLSModel;
  results: ObstacleResult[];
  setResults: (r: ObstacleResult[]) => void;
  onFocus: (lat: number, lon: number) => void;
}

const FIELDS: [keyof ColumnMap, string][] = [
  ['id', 'ID / name'], ['type', 'Type'], ['lat', 'Latitude *'], ['lon', 'Longitude *'],
  ['top', 'Top elevation (MSL)'], ['ground', 'Ground elevation (MSL)'], ['height', 'Height above ground'],
  ['vAcc', 'Vertical accuracy'], ['hAcc', 'Horizontal accuracy'],
];

type Filter = 'all' | 'penetrates' | 'marginal' | 'clear' | 'outside' | 'error';

export default function ObstaclesPanel({ model, results, setResults, onFocus }: Props) {
  const phone = useIsPhone();
  const [file, setFile] = useState<File | null>(null);
  const [headers, setHeaders] = useState<string[]>([]);
  const [preview, setPreview] = useState<Record<string, unknown>[]>([]);
  const [geoRecords, setGeoRecords] = useState<Record<string, unknown>[] | null>(null);
  const [map, setMap] = useState<ColumnMap>({});
  const [units, setUnits] = useState<Units>('m');
  const [opts, setOpts] = useState({ defaultVAcc: 1, defaultHAcc: 1, heightVAcc: 1, margin: 0, useDem: true });
  const [progress, setProgress] = useState<string>('');
  const [filter, setFilter] = useState<Filter>('all');
  const [busy, setBusy] = useState(false);
  const [skipped, setSkipped] = useState(0);

  const onFile = async (f: File) => {
    setFile(f); setResults([]); setProgress(''); setSkipped(0);
    if (/\.(geo)?json$/i.test(f.name)) {
      const recs = geojsonToRecords(JSON.parse(await f.text()));
      const hs = Object.keys(recs[0] ?? {});
      setGeoRecords(recs); setHeaders(hs); setPreview(recs.slice(0, 5));
      const g = guessColumns(hs);
      setMap({ ...g, lat: '__lat', lon: '__lon', top: g.top ?? (recs.some((r) => r.__z !== '') ? '__z' : undefined) });
      return;
    }
    setGeoRecords(null);
    Papa.parse<Record<string, unknown>>(f, {
      header: true, preview: 5, skipEmptyLines: true,
      complete: (r) => {
        const hs = r.meta.fields ?? [];
        setHeaders(hs); setPreview(r.data); setMap(guessColumns(hs));
      },
    });
  };

  const run = async (rows: ObstacleRow[]) => {
    setBusy(true);
    const t0 = performance.now();
    const res = await analyse(model, rows, {
      defaultVAcc: opts.defaultVAcc, defaultHAcc: opts.defaultHAcc, heightVAcc: opts.heightVAcc,
      demVAcc: DEM_DEFAULT_VACC, margin: opts.margin, dem: opts.useDem ? demElevation : undefined,
    }, (d, t) => setProgress(`Analysing ${d.toLocaleString()} / ${t.toLocaleString()}`));
    setResults(res);
    setProgress(`Done: ${res.length.toLocaleString()} obstacles in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
    setBusy(false);
  };

  const analyseFile = () => {
    if (!file || !map.lat || !map.lon) return;
    if (geoRecords) {
      run(geoRecords.map((r, i) => toRow(r, map, units, i)).filter((x): x is ObstacleRow => !!x));
      return;
    }
    const rows: ObstacleRow[] = [];
    setBusy(true);
    setProgress('Reading file…');
    const w = new Worker(new URL('../engine/csvWorker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'rows') { for (const r of m.rows) rows.push(r); setProgress(`Reading file… ${m.read.toLocaleString()} rows`); }
      else if (m.type === 'done') { w.terminate(); setSkipped(m.bad); run(rows); }
      else if (m.type === 'error') { w.terminate(); setBusy(false); setProgress(`Could not read file: ${m.message}`); }
    };
    w.postMessage({ file, map, units });
  };

  const loadAip = () => {
    setFile(null); setHeaders([]);
    run(model.ad.obstacles.map((o) => ({
      id: o.id, type: o.type ?? '', lat: o.lat, lon: o.lon, top: o.top ?? null, ground: o.ground ?? null,
      height: o.height ?? null, vAcc: o.vAcc ?? null, hAcc: o.hAcc ?? null,
    })));
  };

  const counts = useMemo(() => {
    const c: Record<string, number> = { penetrates: 0, marginal: 0, clear: 0, outside: 0, error: 0 };
    for (const r of results) c[r.verdict] = (c[r.verdict] ?? 0) + 1;
    return c;
  }, [results]);

  const shown = useMemo(() => {
    const f = filter === 'all' ? results : results.filter((r) => r.verdict === filter);
    return f.slice().sort((a, b) => (a.clearance ?? 1e9) - (b.clearance ?? 1e9)).slice(0, 500);
  }, [results, filter]);

  return (
    <div className="panel-body">
      <section>
        <h3>Obstacle file analysis</h3>
        {phone ? (
          <p className="warn">Obstacle files are analysed on a PC. Open this app on a computer to upload a file.</p>
        ) : (
          <>
            <p className="muted">CSV / TXT (any delimiter) or GeoJSON. Large files are read in the background.</p>
            <input type="file" accept=".csv,.txt,.tsv,.json,.geojson" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
          </>
        )}
        {model.ad.obstacles.length > 0 && (
          <button className="secondary" onClick={loadAip} disabled={busy}>Check the {model.ad.obstacles.length} AD 2.10 obstacles from the AIP</button>
        )}
      </section>

      {headers.length > 0 && !phone && (
        <section>
          <h3>Columns</h3>
          <div className="grid2">
            {FIELDS.map(([k, label]) => (
              <label key={k}>{label}
                <select value={map[k] ?? ''} onChange={(e) => setMap({ ...map, [k]: e.target.value || undefined })}>
                  <option value="">—</option>
                  {headers.map((h) => <option key={h} value={h}>{h}</option>)}
                </select>
              </label>
            ))}
            <label>Height units
              <select value={units} onChange={(e) => setUnits(e.target.value as Units)}><option value="m">metres</option><option value="ft">feet</option></select>
            </label>
          </div>
          <p className="muted">Give either a top elevation, or a height above ground (ground from the file or from the terrain model).</p>
          <details><summary>Preview (first rows)</summary>
            <div className="scroll"><table className="tbl"><thead><tr>{headers.map((h) => <th key={h}>{h}</th>)}</tr></thead>
              <tbody>{preview.map((r, i) => <tr key={i}>{headers.map((h) => <td key={h}>{String(r[h] ?? '')}</td>)}</tr>)}</tbody></table></div>
          </details>
          <h3>Tolerance</h3>
          <div className="grid2">
            <label>Default vertical accuracy (m)<input type="number" step="0.1" value={opts.defaultVAcc} onChange={(e) => setOpts({ ...opts, defaultVAcc: +e.target.value })} /></label>
            <label>Default horizontal accuracy (m)<input type="number" step="0.1" value={opts.defaultHAcc} onChange={(e) => setOpts({ ...opts, defaultHAcc: +e.target.value })} /></label>
            <label>Height uncertainty (m)<input type="number" step="0.1" value={opts.heightVAcc} onChange={(e) => setOpts({ ...opts, heightVAcc: +e.target.value })} /></label>
            <label>Safety margin (m)<input type="number" step="0.1" value={opts.margin} onChange={(e) => setOpts({ ...opts, margin: +e.target.value })} /></label>
          </div>
          <label className="check"><input type="checkbox" checked={opts.useDem} onChange={(e) => setOpts({ ...opts, useDem: e.target.checked })} /> Use terrain model for missing ground elevations (±{DEM_DEFAULT_VACC} m)</label>
          <button onClick={analyseFile} disabled={busy || !map.lat || !map.lon}>Analyse</button>
        </section>
      )}

      {progress && <p className="muted">{progress}{skipped > 0 && !busy ? ` · ${skipped.toLocaleString()} rows skipped (no valid coordinates)` : ''}</p>}

      {results.length > 0 && (
        <section>
          <h3>Results</h3>
          <div className="chips">
            {(['all', 'penetrates', 'marginal', 'clear', 'outside', 'error'] as Filter[]).filter((f) => f === 'all' || counts[f]).map((f) => (
              <button key={f} className={`chip ${f} ${filter === f ? 'on' : ''}`} onClick={() => setFilter(f)}>
                {f === 'all' ? `All ${results.length}` : `${f === 'error' ? 'No data' : VERDICT_LABEL[f as keyof typeof VERDICT_LABEL].split(' ')[0]} ${counts[f]}`}
              </button>
            ))}
          </div>
          <button className="secondary" onClick={() => downloadText(`ols_results_${model.ad.icao}.csv`, resultsToCsv(results))}>Export CSV (all)</button>
          <div className="scroll">
            <table className="tbl results">
              <thead><tr><th>ID</th><th>Surface</th><th className="num">Top</th><th className="num">Surface</th><th className="num">Clearance</th><th>Verdict</th></tr></thead>
              <tbody>
                {shown.map((r, i) => (
                  <tr key={i} className={r.verdict} onClick={() => onFocus(r.lat, r.lon)}>
                    <td>{r.id}<small>{r.type}</small></td>
                    <td>{r.surface ?? '–'}</td>
                    <td className="num">{fmt(r.topUsed)}</td>
                    <td className="num">{fmt(r.surfaceElev)}</td>
                    <td className="num">{r.clearance === null ? '–' : `${fmt(r.clearance)} ±${fmt(r.tol)}`}</td>
                    <td><span className={`badge ${r.verdict}`}>{r.verdict === 'error' ? 'no data' : r.verdict}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {shown.length === 500 && <p className="muted">Showing the 500 lowest-clearance rows; export CSV for all.</p>}
        </section>
      )}
    </div>
  );
}
