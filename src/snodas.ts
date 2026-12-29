import { promisify } from "node:util";
import { gunzip, gzip } from "node:zlib";
import { cellsPerDegree, height, north, width } from "./snow.js";

const columns = 6935, rows = 3351;
const startRow = (52.875 - north) * cellsPerDegree;
const day = 86_400_000;
type Snapshot = { date: string; grid: DataView; compressed: Buffer };

// Read only the depth member. Never extract paths or buffer the other products.
export async function depthMember(body: ReadableStream<Uint8Array>, stamp: string) {
  const reader = body.getReader();
  let chunk: Uint8Array = new Uint8Array(), remaining = 128 * 1024 ** 2;
  async function take(size: number, keep = true) {
    remaining -= size;
    if (!Number.isSafeInteger(size) || size < 0 || remaining < 0) throw Error("Invalid SNODAS archive");
    const out = Buffer.allocUnsafe(keep ? size : 0);
    for (let offset = 0; offset < size;) {
      if (!chunk.length) {
        const next = await reader.read();
        if (next.done) throw Error("Truncated SNODAS archive");
        chunk = next.value;
      }
      const n = Math.min(chunk.length, size - offset);
      if (keep) out.set(chunk.subarray(0, n), offset);
      chunk = chunk.subarray(n);
      offset += n;
    }
    return out;
  }
  try {
    for (;;) {
      const header = await take(512);
      const name = header.toString("ascii", 0, 100).split("\0")[0];
      if (!name) throw Error("SNODAS depth missing");
      const size = parseInt(header.toString("ascii", 124, 136), 8);
      if (name.replace(/^\.\//, "") === `us_ssmv11036tS__T0001TTNATS${stamp}05HP001.dat.gz`) {
        if (size > 50_000_000) throw Error("Unexpected depth size");
        return await take(size);
      }
      await take(Math.ceil(size / 512) * 512, false);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

async function download(date: string): Promise<Snapshot | undefined> {
  const stamp = date.replaceAll("-", "");
  const month = new Date(date).toLocaleString("en-US", { timeZone: "UTC", month: "short" });
  const folder = `${date.slice(0, 4)}/${date.slice(5, 7)}_${month}`;
  const response = await fetch(`https://noaadata.apps.nsidc.org/NOAA/G02158/masked/${folder}/SNODAS_${stamp}.tar`,
    { signal: AbortSignal.timeout(60_000) });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    if (response.status === 404) return;
    throw Error(`SNODAS HTTP ${response.status}`);
  }
  const packed = await depthMember(response.body, stamp);
  const length = 2 * columns * rows;
  const full = await promisify(gunzip)(packed, { maxOutputLength: length });
  if (full.length !== length) throw Error("Unexpected SNODAS dimensions");
  const crop = Buffer.alloc(width * height * 2);
  for (let row = 0; row < height; row++) {
    const offset = (startRow + row) * columns * 2;
    full.copy(crop, row * width * 2, offset, offset + width * 2);
  }
  return { date, grid: new DataView(crop.buffer, crop.byteOffset, crop.length), compressed: await promisify(gzip)(crop) };
}

export function snowSource(load = download, now = Date.now) {
  let cached: Snapshot | undefined, pending: Promise<Snapshot | undefined> | undefined, next = 0;
  async function refresh() {
    const today = now();
    const iso = (ago: number) => new Date(today - ago * day).toISOString().slice(0, 10);
    if (cached && cached.date < iso(2)) cached = undefined;
    if (today < next || cached?.date === iso(0)) return cached;
    try {
      for (let ago = 0; ago <= 2; ago++) {
        const date = iso(ago);
        if (cached?.date === date) break;
        const snapshot = await load(date);
        if (snapshot) { cached = snapshot; break; }
      }
      next = now() + (cached ? 60 : 5) * 60_000;
    } catch (error) {
      console.warn("SNODAS refresh failed", error);
      next = now() + 60_000;
    }
    return cached;
  }
  return () => pending ??= refresh().finally(() => { pending = undefined; });
}
