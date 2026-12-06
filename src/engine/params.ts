// ICAO Annex 14 Vol I, 8th edition (2018): Table 4-1 (approach runways) and Table 4-2 (take-off runways).
export type Classification = 'NI' | 'NPA' | 'PA1' | 'PA23';

export const CLASS_LABEL: Record<Classification, string> = {
  NI: 'Non-instrument',
  NPA: 'Non-precision approach',
  PA1: 'Precision approach CAT I',
  PA23: 'Precision approach CAT II/III',
};

export interface Section { length: number; slope: number }

export interface ApproachParams {
  conicalSlope: number; conicalHeight: number;
  ihHeight: number; ihRadius: number;
  innerApproach?: { width: number; distThr: number; length: number; slope: number };
  approach: { innerEdge: number; distThr: number; divergence: number; sections: Section[] };
  transitionalSlope: number;
  innerTransitionalSlope?: number;
  balked?: { innerEdge: number; distThr: number | 'endOfStrip' | 1800; divergence: number; slope: number };
}

export interface TakeoffParams {
  innerEdge: number; distEnd: number; divergence: number; finalWidth: number; finalWidthTurning: number; length: number; slope: number;
}

const tbl = (n: 1 | 2 | 3 | 4, a: number, b: number, c: number, d: number) => [a, b, c, d][n - 1];

export function approachParams(cls: Classification, code: number, codeLetter = ''): ApproachParams {
  const n = Math.min(4, Math.max(1, Math.round(code))) as 1 | 2 | 3 | 4;
  const letterF = codeLetter.toUpperCase() === 'F';
  if (cls === 'NI') {
    return {
      conicalSlope: 0.05, conicalHeight: tbl(n, 35, 55, 75, 100),
      ihHeight: 45, ihRadius: tbl(n, 2000, 2500, 4000, 4000),
      approach: {
        innerEdge: tbl(n, 60, 80, 150, 150), distThr: tbl(n, 30, 60, 60, 60), divergence: 0.10,
        sections: [{ length: tbl(n, 1600, 2500, 3000, 3000), slope: tbl(n, 0.05, 0.04, 0.0333, 0.025) }],
      },
      transitionalSlope: n <= 2 ? 0.20 : 0.143,
    };
  }
  if (cls === 'NPA') {
    if (n <= 2) return {
      conicalSlope: 0.05, conicalHeight: 60, ihHeight: 45, ihRadius: 3500,
      approach: { innerEdge: 140, distThr: 60, divergence: 0.15, sections: [{ length: 2500, slope: 0.0333 }] },
      transitionalSlope: 0.20,
    };
    return {
      conicalSlope: 0.05, conicalHeight: n === 3 ? 75 : 100, ihHeight: 45, ihRadius: 4000,
      approach: { innerEdge: 280, distThr: 60, divergence: 0.15,
        sections: [{ length: 3000, slope: 0.02 }, { length: 3600, slope: 0.025 }, { length: 8400, slope: 0 }] },
      transitionalSlope: 0.143,
    };
  }
  // Precision approach
  if (cls === 'PA1' && n <= 2) return {
    conicalSlope: 0.05, conicalHeight: 60, ihHeight: 45, ihRadius: 3500,
    innerApproach: { width: 90, distThr: 60, length: 900, slope: 0.025 },
    approach: { innerEdge: 140, distThr: 60, divergence: 0.15,
      sections: [{ length: 3000, slope: 0.025 }, { length: 12000, slope: 0.03 }] },
    transitionalSlope: 0.143, innerTransitionalSlope: 0.40,
    balked: { innerEdge: 90, distThr: 'endOfStrip', divergence: 0.10, slope: 0.04 },
  };
  const w = letterF ? 140 : 120; // Table 4-1 note e
  return {
    conicalSlope: 0.05, conicalHeight: 100, ihHeight: 45, ihRadius: 4000,
    innerApproach: { width: w, distThr: 60, length: 900, slope: 0.02 },
    approach: { innerEdge: 280, distThr: 60, divergence: 0.15,
      sections: [{ length: 3000, slope: 0.02 }, { length: 3600, slope: 0.025 }, { length: 8400, slope: 0 }] },
    transitionalSlope: 0.143, innerTransitionalSlope: 0.333,
    balked: { innerEdge: w, distThr: 1800, divergence: 0.10, slope: 0.0333 },
  };
}

export function takeoffParams(code: number): TakeoffParams {
  const n = Math.min(4, Math.max(1, Math.round(code))) as 1 | 2 | 3 | 4;
  if (n === 1) return { innerEdge: 60, distEnd: 30, divergence: 0.10, finalWidth: 380, finalWidthTurning: 380, length: 1600, slope: 0.05 };
  if (n === 2) return { innerEdge: 80, distEnd: 60, divergence: 0.10, finalWidth: 580, finalWidthTurning: 580, length: 2500, slope: 0.04 };
  return { innerEdge: 180, distEnd: 60, divergence: 0.125, finalWidth: 1200, finalWidthTurning: 1800, length: 15000, slope: 0.02 };
}

/** Strip extension beyond runway end / threshold (Annex 14 3.4.2). */
export function stripExtension(cls: Classification, code: number): number {
  return code === 1 && cls === 'NI' ? 30 : 60;
}

/** The most demanding classification governs conical/inner horizontal dimensions. */
export const CLASS_RANK: Record<Classification, number> = { NI: 0, NPA: 1, PA1: 2, PA23: 3 };
