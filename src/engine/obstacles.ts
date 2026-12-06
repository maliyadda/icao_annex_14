import { parseCoord } from './geo';
import type { OLSModel } from './surfaces';
import { assess, type Verdict } from './tolerance';

export interface ColumnMap {
  id?: string; type?: string; lat?: string; lon?: string;
  top?: string; ground?: string; height?: string; vAcc?: string; hAcc?: string;
}
export type Units = 'm' | 'ft';

export interface ObstacleRow {
  id: string; type: string; lat: number; lon: number;
  top: number | null; ground: number | null; height: number | null;
  vAcc: number | null; hAcc: number | null;
}

export interface ObstacleResult extends ObstacleRow {
  topUsed: number | null;
  groundSource: 'file' | 'terrain' | 'none';
  verdict: Verdict | 'error';
  surface: string | null;
  surfaceElev: number | null;
  clearance: number | null;
  tol: number;
  note: string;
}

const PATTERNS: [keyof ColumnMap, RegExp][] = [
  ['id', /^(id|obst(acle)?[ _]?(id|no|name)?|name|ident|designator)$/i],
  ['type', /^(type|obst(acle)?[ _]?type|category|class)$/i],
  ['lat', /^(lat|latitude|y|lat[ _]?(dd|deg|dms)?)$/i],
  ['lon', /^(lon|long|lng|longitude|x|lon[ _]?(dd|deg|dms)?)$/i],
  ['top', /(top|^elev(ation)?$|^elev[ _]?(m|amsl|msl)|^alt(itude)?$|amsl)/i],
  ['ground', /(ground|terrain|base|gnd)/i],
  ['height', /^(height|hgt|agl|height[ _]?(agl|m))$/i],
  ['vAcc', /(v(ert(ical)?)?[ _]?acc|vacc)/i],
  ['hAcc', /(h(oriz(ontal)?)?[ _]?acc|hacc)/i],
];

export function guessColumns(headers: string[]): ColumnMap {
  const m: ColumnMap = {};
  for (const [key, re] of PATTERNS) {
    const h = headers.find((x) => re.test(x.trim()) && !Object.values(m).includes(x));
    if (h) m[key] = h;
  }
  return m;
}

const num = (v: unknown): number | null => {
  if (v === undefined || v === null || v === '') return null;
  const n = typeof v === 'number' ? v : parseFloat(String(v).replace(',', '.'));
  return isFinite(n) ? n : null;
};

export function toRow(r: Record<string, unknown>, m: ColumnMap, units: Units, i: number): ObstacleRow | null {
  const k = units === 'ft' ? 0.3048 : 1;
  const lat = m.lat ? parseCoord(r[m.lat] as string, false) : NaN;
  const lon = m.lon ? parseCoord(r[m.lon] as string, true) : NaN;
  if (!isFinite(lat) || !isFinite(lon)) return null;
  const sc = (v: number | null) => (v === null ? null : v * k);
  return {
    id: m.id ? String(r[m.id] ?? '') : String(i + 1),
    type: m.type ? String(r[m.type] ?? '') : '',
    lat, lon,
    top: sc(m.top ? num(r[m.top]) : null),
    ground: sc(m.ground ? num(r[m.ground]) : null),
    height: sc(m.height ? num(r[m.height]) : null),
    vAcc: sc(m.vAcc ? num(r[m.vAcc]) : null),
    hAcc: sc(m.hAcc ? num(r[m.hAcc]) : null),
  };
}

/** GeoJSON Point features -> flat records (geometry -> __lat/__lon/__z). */
export function geojsonToRecords(gj: any): Record<string, unknown>[] {
  const feats = gj.type === 'FeatureCollection' ? gj.features : [gj];
  const out: Record<string, unknown>[] = [];
  for (const f of feats) {
    if (!f?.geometry) continue;
    const coords = f.geometry.type === 'Point' ? [f.geometry.coordinates]
      : f.geometry.type === 'MultiPoint' ? f.geometry.coordinates : [];
    for (const c of coords) out.push({ ...f.properties, __lon: c[0], __lat: c[1], __z: c[2] ?? '' });
  }
  return out;
}

export interface AnalyseOptions {
  defaultVAcc: number;      // when the file gives no vertical accuracy
  defaultHAcc: number;
  heightVAcc: number;       // added uncertainty when top = ground + height
  demVAcc: number;
  margin: number;
  dem?: (lat: number, lon: number) => Promise<number | null>;
}

/** Evaluate obstacles in batches so the browser stays responsive. */
export async function analyse(
  model: OLSModel, rows: ObstacleRow[], o: AnalyseOptions,
  onProgress?: (done: number, total: number) => void,
): Promise<ObstacleResult[]> {
  const out: ObstacleResult[] = new Array(rows.length);
  const reach = model.maxReach();
  const B = 2000;
  for (let i = 0; i < rows.length; i += B) {
    const batch = rows.slice(i, i + B);
    await Promise.all(batch.map(async (r, j) => {
      const res: ObstacleResult = { ...r, topUsed: null, groundSource: 'none', verdict: 'error', surface: null, surfaceElev: null, clearance: null, tol: 0, note: '' };
      const enu = model.frame.toENU(r);
      if (Math.hypot(enu[0], enu[1]) > reach) {
        res.verdict = 'outside';
        res.topUsed = r.top ?? (r.ground !== null && r.height !== null ? r.ground + r.height : null);
        out[i + j] = res;
        return;
      }
      const ev = model.evaluateENU(enu);
      if (!ev.inside) {
        res.verdict = 'outside';
        res.topUsed = r.top ?? (r.ground !== null && r.height !== null ? r.ground + r.height : null);
        out[i + j] = res;
        return;
      }
      let top = r.top, vg = r.vAcc ?? o.defaultVAcc, vh = 0, ground = r.ground;
      if (ground !== null) res.groundSource = 'file';
      if (top === null && r.height !== null) {
        if (ground === null && o.dem) {
          ground = await o.dem(r.lat, r.lon);
          if (ground !== null) { res.groundSource = 'terrain'; vg = o.demVAcc; }
        }
        if (ground !== null) { top = ground + r.height; vh = r.vAcc === null ? o.heightVAcc : 0; }
      }
      res.ground = ground;
      if (top === null) { res.note = 'No top elevation (and no ground + height)'; out[i + j] = res; return; }
      const a = assess(ev, top, { vAccGround: vg, vAccHeight: vh, hAcc: r.hAcc ?? o.defaultHAcc, margin: o.margin });
      Object.assign(res, { topUsed: top, verdict: a.verdict, surface: a.surfaceLabel, surfaceElev: a.surfaceElev, clearance: a.clearance, tol: a.tol });
      out[i + j] = res;
    }));
    onProgress?.(Math.min(rows.length, i + B), rows.length);
    await new Promise((r) => setTimeout(r, 0));
  }
  return out;
}

export function resultsToCsv(rs: ObstacleResult[]): string {
  const h = ['id', 'type', 'lat', 'lon', 'ground_m', 'ground_source', 'top_m', 'governing_surface', 'surface_elev_m', 'clearance_m', 'tolerance_m', 'verdict', 'note'];
  const q = (v: unknown) => {
    const s = v === null || v === undefined ? '' : typeof v === 'number' ? (Number.isInteger(v) ? String(v) : v.toFixed(3)) : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [h.join(','), ...rs.map((r) => [r.id, r.type, r.lat.toFixed(7), r.lon.toFixed(7), r.ground, r.groundSource, r.topUsed, r.surface, r.surfaceElev, r.clearance, r.tol, r.verdict, r.note].map(q).join(','))].join('\n');
}
