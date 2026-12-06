// Ground elevation from public Terrain Tiles (AWS Open Data, Terrarium encoding, heights in m above MSL).
// Source mix in Sri Lanka is mainly SRTM 1-arc-second (~30 m), vertical accuracy roughly +/-5-10 m.
export const DEM_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
export const DEM_ZOOM = 14;
export const DEM_DEFAULT_VACC = 6;

const cache = new Map<string, Promise<Float32Array | null>>();

async function loadTile(z: number, x: number, y: number): Promise<Float32Array | null> {
  const key = `${z}/${x}/${y}`;
  let p = cache.get(key);
  if (!p) {
    p = (async () => {
      try {
        const res = await fetch(DEM_URL.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y)));
        if (!res.ok) return null;
        const bmp = await createImageBitmap(await res.blob());
        const c = new OffscreenCanvas(256, 256);
        const ctx = c.getContext('2d')!;
        ctx.drawImage(bmp, 0, 0);
        const d = ctx.getImageData(0, 0, 256, 256).data;
        const out = new Float32Array(256 * 256);
        for (let i = 0; i < out.length; i++) out[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
        return out;
      } catch {
        return null;
      }
    })();
    cache.set(key, p);
  }
  return p;
}

/** Bilinear ground elevation (m MSL) or null if tiles are unreachable. */
export async function demElevation(lat: number, lon: number, z = DEM_ZOOM): Promise<number | null> {
  const n = 2 ** z;
  const fx = ((lon + 180) / 360) * n * 256;
  const latR = (lat * Math.PI) / 180;
  const fy = ((1 - Math.log(Math.tan(latR) + 1 / Math.cos(latR)) / Math.PI) / 2) * n * 256;
  const px = fx - 0.5, py = fy - 0.5;
  const x0 = Math.floor(px), y0 = Math.floor(py);
  const sample = async (gx: number, gy: number) => {
    const tile = await loadTile(z, Math.floor(gx / 256), Math.floor(gy / 256));
    if (!tile) return null;
    return tile[(((gy % 256) + 256) % 256) * 256 + (((gx % 256) + 256) % 256)];
  };
  const [a, b, c, d] = await Promise.all([sample(x0, y0), sample(x0 + 1, y0), sample(x0, y0 + 1), sample(x0 + 1, y0 + 1)]);
  if (a === null || b === null || c === null || d === null) return null;
  const tx = px - x0, ty = py - y0;
  return a * (1 - tx) * (1 - ty) + b * tx * (1 - ty) + c * (1 - tx) * ty + d * tx * ty;
}
