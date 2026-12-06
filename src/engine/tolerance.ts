import type { Evaluation } from './surfaces';

export type Verdict = 'penetrates' | 'marginal' | 'clear' | 'outside';

export interface ToleranceInput {
  vAccGround: number;   // 1-sigma-ish vertical accuracy of ground elevation (m)
  vAccHeight: number;   // uncertainty of object height above ground (m); 0 if top elevation surveyed
  hAcc: number;         // horizontal position accuracy (m)
  margin: number;       // extra safety margin chosen by the user (m)
}

/** Total tolerance: combined vertical error + horizontal error turned vertical by the surface slope + margin. */
export function tolerance(t: ToleranceInput, slope: number): number {
  return Math.hypot(t.vAccGround, t.vAccHeight) + t.hAcc * slope + t.margin;
}

export interface Assessment {
  verdict: Verdict;
  surfaceElev: number | null;
  surfaceLabel: string | null;
  topElev: number;
  clearance: number | null;   // surface - top (positive = below surface)
  tol: number;
}

export function assess(ev: Evaluation, topElev: number, t: ToleranceInput): Assessment {
  if (!ev.governing) return { verdict: 'outside', surfaceElev: null, surfaceLabel: null, topElev, clearance: null, tol: 0 };
  const tol = tolerance(t, ev.slope);
  const clearance = ev.governing.elev - topElev;
  const verdict: Verdict = clearance < -tol ? 'penetrates' : clearance <= tol ? 'marginal' : 'clear';
  return { verdict, surfaceElev: ev.governing.elev, surfaceLabel: ev.governing.label, topElev, clearance, tol };
}

/** Maximum object height above ground that stays below the governing surface after tolerance. */
export function maxAllowableHeight(ev: Evaluation, groundElev: number, t: ToleranceInput): { height: number | null; tol: number } {
  if (!ev.governing) return { height: null, tol: 0 };
  const tol = tolerance({ ...t, vAccHeight: 0 }, ev.slope);
  return { height: ev.governing.elev - groundElev - tol, tol };
}

export const VERDICT_LABEL: Record<Verdict, string> = {
  penetrates: 'PENETRATES',
  marginal: 'MARGINAL (within tolerance)',
  clear: 'CLEAR',
  outside: 'OUTSIDE OLS',
};
