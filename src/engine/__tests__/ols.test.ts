import { describe, it, expect } from 'vitest';
import data from '../../data/aerodromes.json';
import { aerodromesFromJson } from '../model';
import { OLSModel } from '../surfaces';
import { parseCoord, type ENU } from '../geo';
import { assess, maxAllowableHeight } from '../tolerance';

const ads = aerodromesFromJson(data);
const model = (icao: string) => new OLSModel(ads.find((a) => a.icao === icao)!);

/** Point at distance q from threshold k along its landing direction, lateral t (metres). */
function pt(m: OLSModel, k: 0 | 1, q: number, t: number): ENU {
  const r = m.ad.runways[0];
  const A = m.frame.toENU(r.ends[0].thr), B = m.frame.toENU(r.ends[1].thr);
  const L = Math.hypot(B[0] - A[0], B[1] - A[1]);
  const u = [(B[0] - A[0]) / L, (B[1] - A[1]) / L];
  const v = [-u[1], u[0]];
  const x = k === 0 ? q : L - q, y = k === 0 ? t : -t;
  return [A[0] + x * u[0] + y * v[0], A[1] + x * u[1] + y * v[1]];
}

describe('coordinates', () => {
  it('parses AIP packed DMS', () => {
    expect(parseCoord('071009.08N', false)).toBeCloseTo(7 + 10 / 60 + 9.08 / 3600, 8);
    expect(parseCoord('0795228.51E', true)).toBeCloseTo(79 + 52 / 60 + 28.51 / 3600, 8);
    expect(parseCoord('6.5')).toBe(6.5);
    expect(parseCoord('7°10\'09.08"S')).toBeCloseTo(-(7 + 10 / 60 + 9.08 / 3600), 8);
  });
  it('ENU round trip', () => {
    const m = model('VCBI');
    const p = { lat: 7.2, lon: 79.9 };
    const back = m.frame.toLatLon(m.frame.toENU(p));
    expect(back.lat).toBeCloseTo(p.lat, 7);
    expect(back.lon).toBeCloseTo(p.lon, 7);
  });
});

describe('VCBI (code 4E, precision CAT I both ends)', () => {
  const m = model('VCBI');
  it('runway length from thresholds matches AIP within 10 m', () => {
    const r = m.ad.runways[0];
    const A = m.frame.toENU(r.ends[0].thr), B = m.frame.toENU(r.ends[1].thr);
    expect(Math.abs(Math.hypot(B[0] - A[0], B[1] - A[1]) - 3350)).toBeLessThan(10);
  });
  it('inner horizontal at 45 m above aerodrome elevation', () => {
    expect(m.ihElev).toBe(54);
  });
  it('approach RWY 04 first section 2 %', () => {
    const ev = m.evaluateENU(pt(m, 0, -(60 + 1000), 0));
    expect(ev.hits.find((h) => h.id === 'APP04')!.elev).toBeCloseTo(7.56 + 20, 3);
    // RWY 22 take-off climb (starts at the 289 m clearway end) is lower here and governs
    expect(ev.governing!.id).toBe('TOC22');
    expect(ev.governing!.elev).toBeCloseTo(7.56 + 0.02 * (1060 - 289), 2);
  });
  it('approach RWY 04 second section 2.5 % and horizontal section capped at 150 m', () => {
    expect(m.evaluateENU(pt(m, 0, -(60 + 4000), 0)).hits.find((h) => h.id === 'APP04')!.elev).toBeCloseTo(7.56 + 60 + 25, 3);
    expect(m.evaluateENU(pt(m, 0, -(60 + 10000), 0)).hits.find((h) => h.id === 'APP04')!.elev).toBeCloseTo(7.56 + 150, 3);
  });
  it('inner approach RWY 22 present and equal to approach at centre line', () => {
    const ev = m.evaluateENU(pt(m, 1, -(60 + 500), 0));
    const ia = ev.hits.find((h) => h.id === 'IAP22')!;
    expect(ia.elev).toBeCloseTo(8.31 + 10, 3);
    // outside 120 m width (60 m half width) -> no inner approach
    expect(m.evaluateENU(pt(m, 1, -(60 + 500), 70)).hits.find((h) => h.id === 'IAP22')).toBeUndefined();
  });
  it('transitional beside the strip (14.3 % from strip edge, 200 m strip)', () => {
    const r = m.ad.runways[0];
    const A = m.frame.toENU(r.ends[0].thr), B = m.frame.toENU(r.ends[1].thr);
    const L = Math.hypot(B[0] - A[0], B[1] - A[1]);
    const ev = m.evaluateENU(pt(m, 0, L / 2, 200));
    expect(ev.governing!.type).toBe('transitional');
    expect(ev.governing!.elev).toBeCloseTo((7.56 + 8.31) / 2 + 0.143 * 100, 2);
  });
  it('conical 5 % beyond 4000 m', () => {
    const r = m.ad.runways[0];
    const A = m.frame.toENU(r.ends[0].thr), B = m.frame.toENU(r.ends[1].thr);
    const L = Math.hypot(B[0] - A[0], B[1] - A[1]);
    const ev = m.evaluateENU(pt(m, 0, L / 2, 4500));
    expect(ev.governing!.type).toBe('conical');
    expect(ev.governing!.elev).toBeCloseTo(54 + 25, 2);
    expect(m.evaluateENU(pt(m, 0, L / 2, 2000)).governing!.type).toBe('innerHorizontal');
  });
  it('point far away is outside', () => {
    expect(m.evaluateENU([40000, 40000]).inside).toBe(false);
  });
  it('take-off climb RWY 04 starts at clearway end (260 m)', () => {
    const r = m.ad.runways[0];
    const A = m.frame.toENU(r.ends[0].thr), B = m.frame.toENU(r.ends[1].thr);
    const L = Math.hypot(B[0] - A[0], B[1] - A[1]);
    const toc = (q: number) => m.evaluateENU(pt(m, 0, q, 0)).hits.find((h) => h.id === 'TOC04');
    expect(toc(L + 250)).toBeUndefined();
    expect(toc(L + 260 + 1000)!.elev).toBeCloseTo(8.31 + 20, 3);
  });
});

describe('VCRI (code 4F)', () => {
  const m = model('VCRI');
  it('inner approach RWY 23 is 140 m wide for code letter F', () => {
    expect(m.evaluateENU(pt(m, 1, -(60 + 100), 65)).hits.find((h) => h.id === 'IAP23')).toBeDefined();
    expect(m.evaluateENU(pt(m, 1, -(60 + 100), 75)).hits.find((h) => h.id === 'IAP23')).toBeUndefined();
  });
  it('RWY 05 non-precision: no inner approach', () => {
    expect(m.surfaces.find((s) => s.id === 'IAP05')).toBeUndefined();
    expect(m.surfaces.find((s) => s.id === 'APP05')).toBeDefined();
  });
});

describe('VCCC (code 3C, non-instrument)', () => {
  const m = model('VCCC');
  it('IH 52 m, conical top 127 m, approach 3.33 % for 3000 m only', () => {
    expect(m.ihElev).toBe(52);
    expect(m.conicalTopElev).toBe(127);
    expect(m.evaluateENU(pt(m, 0, -(60 + 1000), 0)).hits.find((h) => h.id === 'APP04')!.elev).toBeCloseTo(7.01 + 33.3, 3);
    expect(m.evaluateENU(pt(m, 0, -(60 + 3100), 0)).hits.find((h) => h.id === 'APP04')).toBeUndefined();
  });
  it('take-off climb RWY 04 from 60 m beyond runway end, 2 %', () => {
    const r = m.ad.runways[0];
    const A = m.frame.toENU(r.ends[0].thr), B = m.frame.toENU(r.ends[1].thr);
    const L = Math.hypot(B[0] - A[0], B[1] - A[1]);
    const ev = m.evaluateENU(pt(m, 0, L + 60 + 1000, 0));
    expect(ev.governing!.id).toBe('TOC04');
    expect(ev.governing!.elev).toBeCloseTo(2.52 + 20, 3);
  });
  it('AD 2.10 obstacle CC_A3_006 (71.3 m) penetrates the inner horizontal (52 m)', () => {
    const o = m.ad.obstacles.find((x) => x.id === 'CC_A3_006')!;
    const ev = m.evaluate(o);
    const a = assess(ev, o.top!, { vAccGround: 0.5, vAccHeight: 0, hAcc: 0.5, margin: 0 });
    expect(a.verdict).toBe('penetrates');
    expect(a.clearance!).toBeLessThan(-15);
  });
  it('max allowable height = surface - ground - tolerance', () => {
    const r = m.ad.runways[0];
    const A = m.frame.toENU(r.ends[0].thr), B = m.frame.toENU(r.ends[1].thr);
    const L = Math.hypot(B[0] - A[0], B[1] - A[1]);
    const ev = m.evaluateENU(pt(m, 0, L / 2, 1500));
    expect(ev.governing!.type).toBe('innerHorizontal');
    const r2 = maxAllowableHeight(ev, 10, { vAccGround: 3, vAccHeight: 0, hAcc: 5, margin: 1 });
    expect(r2.height!).toBeCloseTo(52 - 10 - 4, 6);
  });
});
