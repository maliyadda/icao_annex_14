import type { AerodromeInput, RunwayEndInput } from '../engine/model';
import { CLASS_LABEL, type Classification } from '../engine/params';
import { downloadText } from '../settings';

interface Props {
  ad: AerodromeInput;
  update: (ad: AerodromeInput) => void;
  all: AerodromeInput[];
  replaceAll: (a: AerodromeInput[]) => void;
  reset: () => void;
}

export default function DataPanel({ ad, update, all, replaceAll, reset }: Props) {
  const setEnd = (ri: number, ei: number, patch: Partial<RunwayEndInput>) => {
    const runways = ad.runways.map((r, i) => i !== ri ? r : {
      ...r, ends: r.ends.map((e, j) => (j === ei ? { ...e, ...patch } : e)) as [RunwayEndInput, RunwayEndInput],
    });
    update({ ...ad, runways });
  };
  const n = (v: string) => (v === '' ? 0 : +v);

  return (
    <div className="panel-body">
      <section>
        <h3>{ad.icao} – {ad.name}</h3>
        <p className="muted">Source: Sri Lanka eAIP AIRAC 2026-11-26 (AD 2). Changes are kept on this device.</p>
        <div className="grid2">
          <label>ARP latitude<input type="number" step="0.000001" value={ad.arp.lat} onChange={(e) => update({ ...ad, arp: { ...ad.arp, lat: +e.target.value } })} /></label>
          <label>ARP longitude<input type="number" step="0.000001" value={ad.arp.lon} onChange={(e) => update({ ...ad, arp: { ...ad.arp, lon: +e.target.value } })} /></label>
          <label>Aerodrome elevation (m)<input type="number" step="0.01" value={ad.elevation} onChange={(e) => update({ ...ad, elevation: n(e.target.value) })} /></label>
          <label>Geoid undulation (m)<input type="number" step="0.01" value={ad.geoidUndulation} onChange={(e) => update({ ...ad, geoidUndulation: n(e.target.value) })} /></label>
          <label>Code number
            <select value={ad.codeNumber} onChange={(e) => update({ ...ad, codeNumber: +e.target.value })}>{[1, 2, 3, 4].map((c) => <option key={c}>{c}</option>)}</select>
          </label>
          <label>Code letter
            <select value={ad.codeLetter} onChange={(e) => update({ ...ad, codeLetter: e.target.value })}>
              <option value="">unknown</option>{['A', 'B', 'C', 'D', 'E', 'F'].map((c) => <option key={c}>{c}</option>)}
            </select>
          </label>
          <label>Inner horizontal shape
            <select value={ad.ihShape} onChange={(e) => update({ ...ad, ihShape: e.target.value as 'racetrack' | 'circle' })}>
              <option value="racetrack">Racetrack (circles at strip ends)</option><option value="circle">Circle about ARP</option>
            </select>
          </label>
          <label>Take-off climb final width
            <select value={ad.tocsTurning ? '1' : '0'} onChange={(e) => update({ ...ad, tocsTurning: e.target.value === '1' })}>
              <option value="0">Standard (1200 m)</option><option value="1">Turns &gt;15° IMC/night (1800 m)</option>
            </select>
          </label>
        </div>
        {ad.notes.map((t, i) => <p key={i} className="muted">Note: {t}</p>)}
      </section>

      {ad.runways.map((r, ri) => (
        <section key={ri}>
          <h3>RWY {r.designation}</h3>
          <div className="grid2">
            <label>Runway width (m)<input type="number" value={r.width} onChange={(e) => update({ ...ad, runways: ad.runways.map((x, i) => (i === ri ? { ...x, width: n(e.target.value) } : x)) })} /></label>
            <label>Strip width (m)<input type="number" value={r.stripWidth} onChange={(e) => update({ ...ad, runways: ad.runways.map((x, i) => (i === ri ? { ...x, stripWidth: n(e.target.value) } : x)) })} /></label>
          </div>
          <table className="tbl ends">
            <thead><tr><th></th>{r.ends.map((e) => <th key={e.designator}>RWY {e.designator}</th>)}</tr></thead>
            <tbody>
              <tr><td>Threshold lat</td>{r.ends.map((e, ei) => <td key={ei}><input type="number" step="0.000001" value={e.thr.lat} onChange={(v) => setEnd(ri, ei, { thr: { ...e.thr, lat: +v.target.value } })} /></td>)}</tr>
              <tr><td>Threshold lon</td>{r.ends.map((e, ei) => <td key={ei}><input type="number" step="0.000001" value={e.thr.lon} onChange={(v) => setEnd(ri, ei, { thr: { ...e.thr, lon: +v.target.value } })} /></td>)}</tr>
              <tr><td>THR elevation (m)</td>{r.ends.map((e, ei) => <td key={ei}><input type="number" step="0.01" value={e.thrElev} onChange={(v) => setEnd(ri, ei, { thrElev: n(v.target.value) })} /></td>)}</tr>
              <tr><td>Classification</td>{r.ends.map((e, ei) => <td key={ei}>
                <select value={e.classification} onChange={(v) => setEnd(ri, ei, { classification: v.target.value as Classification })}>
                  {(Object.keys(CLASS_LABEL) as Classification[]).map((c) => <option key={c} value={c}>{CLASS_LABEL[c]}</option>)}
                </select></td>)}</tr>
              <tr><td>Clearway (m)</td>{r.ends.map((e, ei) => <td key={ei}><input type="number" value={e.clearway} onChange={(v) => setEnd(ri, ei, { clearway: n(v.target.value) })} /></td>)}</tr>
              <tr><td>Approach surfaces</td>{r.ends.map((e, ei) => <td key={ei}><input type="checkbox" checked={e.approach} onChange={(v) => setEnd(ri, ei, { approach: v.target.checked })} /></td>)}</tr>
              <tr><td>Take-off climb</td>{r.ends.map((e, ei) => <td key={ei}><input type="checkbox" checked={e.takeoff} onChange={(v) => setEnd(ri, ei, { takeoff: v.target.checked })} /></td>)}</tr>
            </tbody>
          </table>
        </section>
      ))}

      <section>
        <h3>Project file</h3>
        <div className="row">
          <button className="secondary" onClick={() => downloadText('ols_project.json', JSON.stringify({ version: 1, aerodromes: all }, null, 1), 'application/json')}>Export project</button>
          <label className="filebtn secondary">Import project
            <input type="file" accept=".json" onChange={async (e) => {
              const f = e.target.files?.[0]; if (!f) return;
              try { const j = JSON.parse(await f.text()); if (Array.isArray(j.aerodromes)) replaceAll(j.aerodromes); } catch { alert('Not a valid project file'); }
            }} />
          </label>
          <button className="secondary" onClick={() => confirm('Reset all aerodromes to the eAIP data?') && reset()}>Reset to AIP data</button>
        </div>
        <p className="muted">Export on the PC, then import the file on the phone (or just open the app: the four aerodromes are built in).</p>
      </section>
    </div>
  );
}
