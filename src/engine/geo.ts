// WGS-84 geodetic <-> local East-North-Up (ENU) conversions.
const A = 6378137.0;
const F = 1 / 298.257223563;
const E2 = F * (2 - F);
const D2R = Math.PI / 180;

export interface LatLon { lat: number; lon: number }
export type ENU = [number, number]; // east, north (metres)

function toEcef(lat: number, lon: number, h = 0): [number, number, number] {
  const p = lat * D2R, l = lon * D2R;
  const sp = Math.sin(p), cp = Math.cos(p);
  const n = A / Math.sqrt(1 - E2 * sp * sp);
  return [(n + h) * cp * Math.cos(l), (n + h) * cp * Math.sin(l), (n * (1 - E2) + h) * sp];
}

function fromEcef(x: number, y: number, z: number): LatLon {
  const lon = Math.atan2(y, x);
  const p = Math.hypot(x, y);
  let lat = Math.atan2(z, p * (1 - E2));
  for (let i = 0; i < 6; i++) {
    const sp = Math.sin(lat);
    const n = A / Math.sqrt(1 - E2 * sp * sp);
    const h = p / Math.cos(lat) - n;
    lat = Math.atan2(z, p * (1 - (E2 * n) / (n + h)));
  }
  return { lat: lat / D2R, lon: lon / D2R };
}

/** Local tangent plane anchored at an origin (normally the ARP). */
export class LocalFrame {
  private o: [number, number, number];
  private sl: number; private cl: number; private sp: number; private cp: number;
  constructor(public origin: LatLon) {
    this.o = toEcef(origin.lat, origin.lon, 0);
    this.sl = Math.sin(origin.lon * D2R); this.cl = Math.cos(origin.lon * D2R);
    this.sp = Math.sin(origin.lat * D2R); this.cp = Math.cos(origin.lat * D2R);
  }
  toENU(p: LatLon): ENU {
    const [x, y, z] = toEcef(p.lat, p.lon, 0);
    const dx = x - this.o[0], dy = y - this.o[1], dz = z - this.o[2];
    const e = -this.sl * dx + this.cl * dy;
    const n = -this.sp * this.cl * dx - this.sp * this.sl * dy + this.cp * dz;
    return [e, n];
  }
  toLatLon([e, n]: ENU): LatLon {
    // Inverse on the ellipsoid surface (u = 0); iterate once to project back onto h=0.
    let u = 0;
    let res: LatLon = { lat: 0, lon: 0 };
    for (let i = 0; i < 3; i++) {
      const dx = -this.sl * e - this.sp * this.cl * n + this.cp * this.cl * u;
      const dy = this.cl * e - this.sp * this.sl * n + this.cp * this.sl * u;
      const dz = this.cp * n + this.sp * u;
      res = fromEcef(this.o[0] + dx, this.o[1] + dy, this.o[2] + dz);
      // height of that point above ellipsoid ~ u - curvature drop; correct u so h = 0
      const back = toEcef(res.lat, res.lon, 0);
      const bx = back[0] - this.o[0], by = back[1] - this.o[1], bz = back[2] - this.o[2];
      const bu = this.cp * this.cl * bx + this.cp * this.sl * by + this.sp * bz;
      u = bu;
    }
    return res;
  }
}

/** Parse "071009.08N", "0795228.51E", "7°10'09.08\"N" or decimal degrees. */
export function parseCoord(input: string | number, isLon?: boolean): number {
  if (typeof input === 'number') return input;
  const s = String(input).trim().toUpperCase();
  if (s === '') return NaN;
  if (/^[+-]?\d+(\.\d+)?$/.test(s)) return parseFloat(s);
  const hemi = (s.match(/[NSEW]/) || [''])[0];
  const sign = hemi === 'S' || hemi === 'W' || s.startsWith('-') ? -1 : 1;
  const parts = s.replace(/[NSEW+-]/g, ' ').match(/\d+(\.\d+)?/g);
  if (!parts) return NaN;
  if (parts.length >= 2) {
    const [d, m, sec] = parts.map(Number);
    return sign * (d + (m || 0) / 60 + (sec || 0) / 3600);
  }
  // packed DDMMSS.ss / DDDMMSS.ss
  const [ip, fp = ''] = parts[0].split('.');
  const degLen = isLon === undefined ? (ip.length >= 7 ? 3 : 2) : isLon ? 3 : 2;
  if (ip.length < degLen + 4) return sign * parseFloat(parts[0]);
  const d = +ip.slice(0, degLen), m = +ip.slice(degLen, degLen + 2);
  const sec = parseFloat(ip.slice(degLen + 2) + (fp ? '.' + fp : ''));
  return sign * (d + m / 60 + sec / 3600);
}
