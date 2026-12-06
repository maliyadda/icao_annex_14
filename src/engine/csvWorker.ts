// Parses a (possibly very large) obstacle CSV off the main thread and returns normalised rows.
import Papa from 'papaparse';
import { toRow, type ColumnMap, type ObstacleRow, type Units } from './obstacles';

self.onmessage = (ev: MessageEvent<{ file: File; map: ColumnMap; units: Units }>) => {
  const { file, map, units } = ev.data;
  let i = 0, bad = 0;
  let buf: ObstacleRow[] = [];
  Papa.parse<Record<string, unknown>>(file, {
    header: true,
    skipEmptyLines: true,
    chunkSize: 1024 * 1024,
    chunk: (c) => {
      for (const r of c.data) { const o = toRow(r, map, units, i++); if (o) buf.push(o); else bad++; }
      (self as any).postMessage({ type: 'rows', rows: buf, read: i });
      buf = [];
    },
    complete: () => (self as any).postMessage({ type: 'done', read: i, bad }),
    error: (e) => (self as any).postMessage({ type: 'error', message: e.message }),
  });
};
