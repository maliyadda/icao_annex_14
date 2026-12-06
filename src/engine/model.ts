import type { LatLon } from './geo';
import { parseCoord } from './geo';
import type { Classification } from './params';

export interface RunwayEndInput {
  designator: string;
  thr: LatLon;
  thrElev: number;          // m MSL
  classification: Classification;
  clearway: number;         // m beyond the far runway end when taking off in this direction
  approach: boolean;        // build approach surfaces for landings on this end
  takeoff: boolean;         // build take-off climb surface for take-offs in this direction
}

export interface RunwayInput {
  designation: string;
  width: number;
  stripWidth: number;
  ends: [RunwayEndInput, RunwayEndInput];
}

export interface ObstacleInput {
  id: string;
  type?: string;
  lat: number;
  lon: number;
  top?: number;     // top elevation m MSL
  ground?: number;  // ground elevation m MSL
  height?: number;  // height above ground m
  vAcc?: number;
  hAcc?: number;
  remarks?: string;
}

export interface AerodromeInput {
  icao: string;
  name: string;
  arp: LatLon;
  elevation: number;
  geoidUndulation: number;
  codeNumber: number;
  codeLetter: string;
  ihShape: 'racetrack' | 'circle';
  tocsTurning: boolean;
  runways: RunwayInput[];
  obstacles: ObstacleInput[];
  notes: string[];
}

const CLS: Record<string, Classification> = {
  'Non-instrument': 'NI',
  'Non-precision approach': 'NPA',
  'Precision approach CAT I': 'PA1',
  'Precision approach CAT II/III': 'PA23',
};

function len(v: unknown): number {
  if (typeof v !== 'string') return 0;
  const m = v.match(/^(\d+(\.\d+)?)\s*x/i);
  return m ? parseFloat(m[1]) : 0;
}

/** Convert the eAIP-derived JSON (src/data/aerodromes.json) into engine inputs. */
export function aerodromesFromJson(json: any): AerodromeInput[] {
  return json.aerodromes.map((a: any): AerodromeInput => ({
    icao: a.icao,
    name: a.name,
    arp: { lat: a.arp.lat, lon: a.arp.lon },
    elevation: a.elevation_m_msl,
    geoidUndulation: a.geoid_undulation_m,
    codeNumber: a.code_number,
    codeLetter: /^[A-F]$/.test(a.code_letter) ? a.code_letter : '',
    ihShape: 'racetrack',
    tocsTurning: false,
    notes: [a.code_number_basis].filter(Boolean),
    runways: a.runways.map((r: any): RunwayInput => ({
      designation: r.designation,
      width: r.width_m,
      stripWidth: r.strip_width_m,
      ends: r.ends.map((e: any): RunwayEndInput => ({
        designator: e.designator,
        thr: { lat: e.threshold.lat, lon: e.threshold.lon },
        thrElev: e.threshold_elev_m_msl,
        classification: CLS[e.classification] ?? 'NI',
        clearway: len(e.clearway),
        approach: true,
        takeoff: true,
      })) as [RunwayEndInput, RunwayEndInput],
    })),
    obstacles: Array.isArray(a.obstacles_ad_2_10)
      ? a.obstacles_ad_2_10.map((o: any): ObstacleInput => ({
          id: o.id, type: o.type,
          lat: o.position.lat ?? parseCoord(o.position.lat_dms, false),
          lon: o.position.lon ?? parseCoord(o.position.lon_dms, true),
          top: o.top_elev_m_msl, height: o.height_agl_m,
          ground: o.top_elev_m_msl - o.height_agl_m,
          vAcc: 0.5, hAcc: 0.5, remarks: o.remarks,
        }))
      : [],
  }));
}
