// Builds ICAO Annex 14 (8th ed.) obstacle limitation surfaces for one aerodrome and evaluates points against them.
// All geometry is computed in a local ENU frame (metres) centred on the ARP. Elevations are metres MSL.
import { LocalFrame, type ENU, type LatLon } from './geo';
import type { AerodromeInput, RunwayInput } from './model';
import {
  approachParams, takeoffParams, stripExtension, CLASS_RANK,
  type ApproachParams, type Classification,
} from './params';

export type SurfaceType =
  | 'conical' | 'innerHorizontal' | 'takeoff' | 'approach'
  | 'transitional' | 'innerApproach' | 'innerTransitional' | 'balked';

export const SURFACE_LABEL: Record<SurfaceType, string> = {
  approach: 'Approach',
  innerApproach: 'Inner approach',
  transitional: 'Transitional',
  innerTransitional: 'Inner transitional',
  innerHorizontal: 'Inner horizontal',
  conical: 'Conical',
  balked: 'Balked landing',
  takeoff: 'Take-off climb',
};

/** Drawing order (bottom first). */
export const SURFACE_ORDER: SurfaceType[] = [
  'conical', 'innerHorizontal', 'takeoff', 'approach', 'transitional', 'innerApproach', 'innerTransitional', 'balked',
];

export type P3 = [number, number, number]; // east, north, elevation (m MSL)

export interface Surface {
  id: string;
  type: SurfaceType;
  label: string;
  elevAt(p: ENU): number | null;
  polys: P3[][];
}

export interface Hit { id: string; type: SurfaceType; label: string; elev: number }

export interface Evaluation {
  inside: boolean;
  hits: Hit[];            // sorted, lowest first
  governing: Hit | null;  // lowest surface at this point
  slope: number;          // gradient of governing surface (m/m), for horizontal-error tolerance
}

const EPS = 1e-6;

/** Geometry helper for one runway: station x along A->B, lateral y (left +). */
class RunwayFrame {
  A: ENU; B: ENU; u: ENU; v: ENU; L: number; zA: number; zB: number;
  constructor(frame: LocalFrame, public rwy: RunwayInput) {
    this.A = frame.toENU(rwy.ends[0].thr);
    this.B = frame.toENU(rwy.ends[1].thr);
    const dx = this.B[0] - this.A[0], dy = this.B[1] - this.A[1];
    this.L = Math.hypot(dx, dy);
    this.u = [dx / this.L, dy / this.L];
    this.v = [-this.u[1], this.u[0]];
    this.zA = rwy.ends[0].thrElev;
    this.zB = rwy.ends[1].thrElev;
  }
  xy(p: ENU): [number, number] {
    const dx = p[0] - this.A[0], dy = p[1] - this.A[1];
    return [dx * this.u[0] + dy * this.u[1], dx * this.v[0] + dy * this.v[1]];
  }
  at(x: number, y: number): ENU {
    return [this.A[0] + x * this.u[0] + y * this.v[0], this.A[1] + x * this.u[1] + y * this.v[1]];
  }
  /** Centre-line elevation (linear between thresholds, flat beyond). */
  zc(x: number): number {
    if (x <= 0) return this.zA;
    if (x >= this.L) return this.zB;
    return this.zA + ((this.zB - this.zA) * x) / this.L;
  }
  /** q = distance from threshold k along its landing direction; t = lateral. */
  qt(k: 0 | 1, p: ENU): [number, number] {
    const [x, y] = this.xy(p);
    return k === 0 ? [x, y] : [this.L - x, -y];
  }
  fromQT(k: 0 | 1, q: number, t: number, z: number): P3 {
    const e = k === 0 ? this.at(q, t) : this.at(this.L - q, -t);
    return [e[0], e[1], z];
  }
  zq(k: 0 | 1, q: number): number {
    return this.zc(k === 0 ? q : this.L - q);
  }
}

function quad(a: P3, b: P3, c: P3, d: P3): P3[] { return [a, b, c, d]; }

/** Piecewise-linear approach profile: height above threshold at distance s' from the inner edge. */
function approachHeight(sections: { length: number; slope: number }[], sp: number): number {
  let h = 0, s0 = 0;
  for (const sec of sections) {
    const s1 = s0 + sec.length;
    if (sp <= s1) return h + sec.slope * (sp - s0);
    h += sec.slope * sec.length;
    s0 = s1;
  }
  return h;
}
const totalLen = (sections: { length: number }[]) => sections.reduce((a, s) => a + s.length, 0);

/** Distance (along the profile) at which the approach reaches dz above threshold; Infinity if never. */
function approachDistToHeight(sections: { length: number; slope: number }[], dz: number): number {
  let h = 0, s0 = 0;
  for (const sec of sections) {
    if (sec.slope > 0 && h + sec.slope * sec.length >= dz) return s0 + (dz - h) / sec.slope;
    h += sec.slope * sec.length;
    s0 += sec.length;
  }
  return Infinity;
}

export class OLSModel {
  frame: LocalFrame;
  surfaces: Surface[] = [];
  ihElev: number;
  ihRadius: number;
  conicalTopElev: number;
  outerRadius: number;
  private runways: RunwayFrame[];
  private ihCentres: [ENU, ENU][] = [];

  constructor(public ad: AerodromeInput) {
    this.frame = new LocalFrame(ad.arp);
    this.runways = ad.runways.map((r) => new RunwayFrame(this.frame, r));

    // Inner horizontal / conical use the most demanding runway classification at the aerodrome.
    let top: Classification = 'NI';
    for (const r of ad.runways) for (const e of r.ends) if (CLASS_RANK[e.classification] > CLASS_RANK[top]) top = e.classification;
    const ap = approachParams(top, ad.codeNumber, ad.codeLetter);
    this.ihElev = ad.elevation + ap.ihHeight;
    this.ihRadius = ap.ihRadius;
    this.conicalTopElev = this.ihElev + ap.conicalHeight;
    this.outerRadius = ap.ihRadius + ap.conicalHeight / ap.conicalSlope;

    for (const rf of this.runways) {
      const rankA = CLASS_RANK[rf.rwy.ends[0].classification], rankB = CLASS_RANK[rf.rwy.ends[1].classification];
      const se = stripExtension(rankA >= rankB ? rf.rwy.ends[0].classification : rf.rwy.ends[1].classification, ad.codeNumber);
      this.ihCentres.push(ad.ihShape === 'circle' ? [[0, 0], [0, 0]] : [rf.at(-se, 0), rf.at(rf.L + se, 0)]);
    }

    this.buildInnerHorizontalAndConical(ap);
    this.runways.forEach((rf, i) => this.buildRunway(rf, i));
  }

  // ---------- Inner horizontal & conical ----------
  private distToIH(p: ENU): number {
    let d = Infinity;
    for (const [c1, c2] of this.ihCentres) {
      const vx = c2[0] - c1[0], vy = c2[1] - c1[1];
      const l2 = vx * vx + vy * vy;
      let t = l2 > 0 ? ((p[0] - c1[0]) * vx + (p[1] - c1[1]) * vy) / l2 : 0;
      t = Math.max(0, Math.min(1, t));
      d = Math.min(d, Math.hypot(p[0] - (c1[0] + t * vx), p[1] - (c1[1] + t * vy)));
    }
    return d;
  }

  private ring(c1: ENU, c2: ENU, R: number, n = 48): ENU[] {
    const vx = c2[0] - c1[0], vy = c2[1] - c1[1];
    const l = Math.hypot(vx, vy);
    const u: ENU = l > 0 ? [vx / l, vy / l] : [1, 0];
    const v: ENU = [-u[1], u[0]];
    const pts: ENU[] = [];
    const arc = (c: ENU, a0: number) => {
      for (let i = 0; i <= n; i++) {
        const a = a0 + (Math.PI * i) / n;
        pts.push([c[0] + R * (Math.cos(a) * u[0] + Math.sin(a) * v[0]), c[1] + R * (Math.cos(a) * u[1] + Math.sin(a) * v[1])]);
      }
    };
    arc(c2, -Math.PI / 2);
    arc(c1, Math.PI / 2);
    return pts;
  }

  private buildInnerHorizontalAndConical(ap: ApproachParams) {
    const R = ap.ihRadius, W = ap.conicalHeight / ap.conicalSlope;
    const ih = this.ihElev;
    const ihPolys: P3[][] = [], conPolys: P3[][] = [];
    for (const [c1, c2] of this.ihCentres) {
      const inner = this.ring(c1, c2, R), outer = this.ring(c1, c2, R + W);
      ihPolys.push(inner.map((p) => [p[0], p[1], ih] as P3));
      for (let i = 0; i < inner.length; i++) {
        const j = (i + 1) % inner.length;
        conPolys.push(quad([inner[i][0], inner[i][1], ih], [inner[j][0], inner[j][1], ih],
          [outer[j][0], outer[j][1], this.conicalTopElev], [outer[i][0], outer[i][1], this.conicalTopElev]));
      }
    }
    this.surfaces.push({
      id: 'IHS', type: 'innerHorizontal', label: 'Inner horizontal',
      elevAt: (p) => (this.distToIH(p) <= R + EPS ? ih : null),
      polys: ihPolys,
    });
    this.surfaces.push({
      id: 'CON', type: 'conical', label: 'Conical',
      elevAt: (p) => {
        const d = this.distToIH(p) - R;
        return d > 0 && d <= W + EPS ? ih + ap.conicalSlope * d : null;
      },
      polys: conPolys,
    });
  }

  // ---------- Runway-related surfaces ----------
  private buildRunway(rf: RunwayFrame, ri: number) {
    const ad = this.ad, rwy = rf.rwy, IH = this.ihElev;
    const ends = rwy.ends;
    const params = ends.map((e) => approachParams(e.classification, ad.codeNumber, ad.codeLetter));
    const rankA = CLASS_RANK[ends[0].classification], rankB = CLASS_RANK[ends[1].classification];
    const gov = rankA >= rankB ? 0 : 1;
    const st = Math.min(params[0].transitionalSlope, params[1].transitionalSlope);
    const se = stripExtension(ends[gov].classification, ad.codeNumber);
    const hs = rwy.stripWidth / 2;
    const tag = this.runways.length > 1 ? ` RWY ${rwy.designation}` : '';

    // Transitional along the strip sides
    const stripPolys: P3[][] = [];
    for (const side of [1, -1]) {
      const xs = [-se, 0, rf.L, rf.L + se];
      for (let i = 0; i < 3; i++) {
        const xa = xs[i], xb = xs[i + 1];
        const za = rf.zc(xa), zb = rf.zc(xb);
        const pa = rf.at(xa, side * hs), pb = rf.at(xb, side * hs);
        const qa = rf.at(xa, side * (hs + (IH - za) / st)), qb = rf.at(xb, side * (hs + (IH - zb) / st));
        stripPolys.push(quad([pa[0], pa[1], za], [pb[0], pb[1], zb], [qb[0], qb[1], IH], [qa[0], qa[1], IH]));
      }
    }
    const transPolys: P3[][] = [...stripPolys];
    const transEval: ((p: ENU) => number | null)[] = [
      (p) => {
        const [x, y] = rf.xy(p);
        if (x < -se - EPS || x > rf.L + se + EPS || Math.abs(y) < hs - EPS) return null;
        const z = rf.zc(x) + st * (Math.abs(y) - hs);
        return z <= IH + EPS ? z : null;
      },
    ];

    ends.forEach((end, k0) => {
      const k = k0 as 0 | 1;
      const P = params[k];
      const zT = end.thrElev;
      const d = P.approach.distThr;
      const ie2 = P.approach.innerEdge / 2;
      const div = P.approach.divergence;
      const secs = P.approach.sections;
      const total = totalLen(secs);
      const hw = (sp: number) => ie2 + div * sp;
      const name = `RWY ${end.designator}`;

      if (end.approach) {
        // ---- Approach surface ----
        const polys: P3[][] = [];
        let s0 = 0;
        for (const sec of secs) {
          const s1 = s0 + sec.length;
          const z0 = zT + approachHeight(secs, s0), z1 = zT + approachHeight(secs, s1);
          polys.push(quad(
            rf.fromQT(k, -(d + s0), -hw(s0), z0), rf.fromQT(k, -(d + s1), -hw(s1), z1),
            rf.fromQT(k, -(d + s1), hw(s1), z1), rf.fromQT(k, -(d + s0), hw(s0), z0)));
          s0 = s1;
        }
        this.surfaces.push({
          id: `APP${end.designator}`, type: 'approach', label: `Approach ${name}`,
          elevAt: (p) => {
            const [q, t] = rf.qt(k, p);
            const sp = -q - d;
            if (sp < -EPS || sp > total + EPS || Math.abs(t) > hw(sp) + EPS) return null;
            return zT + approachHeight(secs, Math.max(0, sp));
          },
          polys,
        });

        // ---- Transitional along the approach sides (up to inner horizontal) ----
        const sMax = Math.min(total, approachDistToHeight(secs, IH - zT));
        if (sMax > 0) {
          const brk = [0];
          let acc = 0;
          for (const sec of secs) { acc += sec.length; if (acc < sMax) brk.push(acc); }
          brk.push(sMax);
          for (const side of [1, -1]) {
            for (let i = 0; i < brk.length - 1; i++) {
              const sa = brk[i], sb = brk[i + 1];
              const za = zT + approachHeight(secs, sa), zb = zT + approachHeight(secs, sb);
              transPolys.push(quad(
                rf.fromQT(k, -(d + sa), side * hw(sa), za), rf.fromQT(k, -(d + sb), side * hw(sb), zb),
                rf.fromQT(k, -(d + sb), side * (hw(sb) + (IH - zb) / st), IH),
                rf.fromQT(k, -(d + sa), side * (hw(sa) + (IH - za) / st), IH)));
            }
          }
          transEval.push((p) => {
            const [q, t] = rf.qt(k, p);
            const sp = -q - d;
            if (sp < -EPS || sp > sMax + EPS) return null;
            const w = hw(Math.max(0, sp));
            if (Math.abs(t) < w - EPS) return null;
            const z = zT + approachHeight(secs, Math.max(0, sp)) + st * (Math.abs(t) - w);
            return z <= IH + EPS ? z : null;
          });
        }

        // ---- Precision approach OFZ surfaces ----
        if (P.innerApproach && P.balked && P.innerTransitionalSlope) {
          const ia = P.innerApproach, bl = P.balked, sit = P.innerTransitionalSlope;
          const w2 = ia.width / 2;
          // Inner approach
          const zIa1 = zT + ia.slope * ia.length;
          this.surfaces.push({
            id: `IAP${end.designator}`, type: 'innerApproach', label: `Inner approach ${name}`,
            elevAt: (p) => {
              const [q, t] = rf.qt(k, p);
              const sp = -q - ia.distThr;
              if (sp < -EPS || sp > ia.length + EPS || Math.abs(t) > w2 + EPS) return null;
              return zT + ia.slope * Math.max(0, sp);
            },
            polys: [quad(
              rf.fromQT(k, -ia.distThr, -w2, zT), rf.fromQT(k, -(ia.distThr + ia.length), -w2, zIa1),
              rf.fromQT(k, -(ia.distThr + ia.length), w2, zIa1), rf.fromQT(k, -ia.distThr, w2, zT))],
          });

          // Balked landing
          const qb = bl.distThr === 'endOfStrip' ? rf.L + se : Math.min(bl.distThr, rf.L);
          const zb0 = rf.zq(k, qb);
          const bLen = Math.max(0, (IH - zb0) / bl.slope);
          const bhw = (qq: number) => bl.innerEdge / 2 + bl.divergence * qq;
          this.surfaces.push({
            id: `BLS${end.designator}`, type: 'balked', label: `Balked landing ${name}`,
            elevAt: (p) => {
              const [q, t] = rf.qt(k, p);
              const qq = q - qb;
              if (qq < -EPS || qq > bLen + EPS || Math.abs(t) > bhw(Math.max(0, qq)) + EPS) return null;
              return zb0 + bl.slope * Math.max(0, qq);
            },
            polys: [quad(
              rf.fromQT(k, qb, -bhw(0), zb0), rf.fromQT(k, qb + bLen, -bhw(bLen), IH),
              rf.fromQT(k, qb + bLen, bhw(bLen), IH), rf.fromQT(k, qb, bhw(0), zb0))],
          });

          // Inner transitional: along inner approach, along runway to balked landing, along balked landing
          const itPolys: P3[][] = [];
          const off = (z: number) => (IH - z) / sit;
          for (const side of [1, -1]) {
            // (a) along inner approach
            itPolys.push(quad(
              rf.fromQT(k, -ia.distThr, side * w2, zT), rf.fromQT(k, -(ia.distThr + ia.length), side * w2, zIa1),
              rf.fromQT(k, -(ia.distThr + ia.length), side * (w2 + off(zIa1)), IH),
              rf.fromQT(k, -ia.distThr, side * (w2 + off(zT)), IH)));
            // (b) along runway from inner-approach start to balked landing inner edge
            const qs = [-ia.distThr, 0, qb];
            for (let i = 0; i < 2; i++) {
              const za = rf.zq(k, qs[i]), zb = rf.zq(k, qs[i + 1]);
              itPolys.push(quad(
                rf.fromQT(k, qs[i], side * w2, za), rf.fromQT(k, qs[i + 1], side * w2, zb),
                rf.fromQT(k, qs[i + 1], side * (w2 + off(zb)), IH), rf.fromQT(k, qs[i], side * (w2 + off(za)), IH)));
            }
            // (c) along balked landing sides
            itPolys.push([
              rf.fromQT(k, qb, side * bhw(0), zb0), rf.fromQT(k, qb + bLen, side * bhw(bLen), IH),
              rf.fromQT(k, qb, side * (bhw(0) + off(zb0)), IH)]);
          }
          this.surfaces.push({
            id: `ITS${end.designator}`, type: 'innerTransitional', label: `Inner transitional ${name}`,
            elevAt: (p) => {
              const [q, t] = rf.qt(k, p);
              const at = Math.abs(t);
              let z: number | null = null;
              if (q <= -ia.distThr + EPS) {
                const sp = -q - ia.distThr;
                if (sp <= ia.length + EPS && at >= w2 - EPS) z = zT + ia.slope * Math.max(0, sp) + sit * (at - w2);
              } else if (q <= qb + EPS) {
                if (at >= w2 - EPS) z = rf.zq(k, q) + sit * (at - w2);
              } else {
                const qq = q - qb;
                if (qq <= bLen + EPS && at >= bhw(qq) - EPS) z = zb0 + bl.slope * qq + sit * (at - bhw(qq));
              }
              return z !== null && z <= IH + EPS ? z : null;
            },
            polys: itPolys,
          });
        }
      }

      // ---- Take-off climb (take-off in the landing direction of this end) ----
      if (end.takeoff) {
        const T = takeoffParams(ad.codeNumber);
        const q0 = rf.L + Math.max(T.distEnd, end.clearway);
        const z0 = rf.zq(k, rf.L);
        const fw2 = (ad.tocsTurning ? T.finalWidthTurning : T.finalWidth) / 2;
        const thw = (qq: number) => Math.min(T.innerEdge / 2 + T.divergence * qq, fw2);
        const qDiv = Math.min(T.length, (fw2 - T.innerEdge / 2) / T.divergence);
        const pts = [0, qDiv, T.length].filter((v, i, a) => i === 0 || v > a[i - 1]);
        const polys: P3[][] = [];
        for (let i = 0; i < pts.length - 1; i++) {
          const a = pts[i], b = pts[i + 1];
          polys.push(quad(
            rf.fromQT(k, q0 + a, -thw(a), z0 + T.slope * a), rf.fromQT(k, q0 + b, -thw(b), z0 + T.slope * b),
            rf.fromQT(k, q0 + b, thw(b), z0 + T.slope * b), rf.fromQT(k, q0 + a, thw(a), z0 + T.slope * a)));
        }
        this.surfaces.push({
          id: `TOC${end.designator}`, type: 'takeoff', label: `Take-off climb ${name}`,
          elevAt: (p) => {
            const [q, t] = rf.qt(k, p);
            const qq = q - q0;
            if (qq < -EPS || qq > T.length + EPS || Math.abs(t) > thw(Math.max(0, qq)) + EPS) return null;
            return z0 + T.slope * Math.max(0, qq);
          },
          polys,
        });
      }
    });

    this.surfaces.push({
      id: `TRS${ri}`, type: 'transitional', label: `Transitional${tag}`,
      elevAt: (p) => {
        let best: number | null = null;
        for (const f of transEval) { const z = f(p); if (z !== null && (best === null || z < best)) best = z; }
        return best;
      },
      polys: transPolys,
    });
  }

  // ---------- Evaluation ----------
  evaluateENU(p: ENU): Evaluation {
    const hits: Hit[] = [];
    for (const s of this.surfaces) {
      const z = s.elevAt(p);
      if (z !== null) hits.push({ id: s.id, type: s.type, label: s.label, elev: z });
    }
    hits.sort((a, b) => a.elev - b.elev);
    const governing = hits[0] ?? null;
    let slope = 0;
    if (governing) {
      const s = this.surfaces.find((x) => x.id === governing.id)!;
      const h = 1;
      const ze = s.elevAt([p[0] + h, p[1]]), zw = s.elevAt([p[0] - h, p[1]]);
      const zn = s.elevAt([p[0], p[1] + h]), zs = s.elevAt([p[0], p[1] - h]);
      const gx = ze !== null && zw !== null ? (ze - zw) / (2 * h) : ze !== null ? (ze - governing.elev) / h : zw !== null ? (governing.elev - zw) / h : 0;
      const gy = zn !== null && zs !== null ? (zn - zs) / (2 * h) : zn !== null ? (zn - governing.elev) / h : zs !== null ? (governing.elev - zs) / h : 0;
      slope = Math.hypot(gx, gy);
    }
    return { inside: hits.length > 0, hits, governing, slope };
  }

  evaluate(p: LatLon): Evaluation {
    return this.evaluateENU(this.frame.toENU(p));
  }

  /** Quick reject: farther than any surface can reach (outer conical ring or 15 km approach/TOCS + margin). */
  maxReach(): number {
    let r = this.outerRadius;
    for (const rf of this.runways) r = Math.max(r, rf.L / 2 + 15000 + 2000);
    return r + 5000;
  }
}
