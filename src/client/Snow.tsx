import { useEffect, useState } from "react";
import type { Map as MapLibreMap } from "maplibre-gl";
import { cellsPerDegree, east, height, north, south, west, width, type SnowEstimate, type SnowReport } from "../snow.js";
import type { JobSnapshot } from "../model.js";
import { savedResultsURL } from "./JobsDialog.js";
import { request } from "./request.js";
import type { UnitSystem } from "./units.js";

export function useSnow(job?: JobSnapshot) {
  const [visible, show] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ url: string; report?: SnowReport }>();
  const url = job ? savedResultsURL(job, "snow") : visible ? "/api/snow" : "";
  useEffect(() => {
    if (!url) { setResult(undefined); return; }
    const controller = new AbortController();
    const { signal } = controller;
    let timer: number;
    async function refresh() {
      const report = await request<SnowReport>(url, signal).catch(() => undefined);
      if (signal.aborted) return;
      setResult(previous => previous?.url === url && previous.report?.date === report?.date
        ? previous : { url, report });
      timer = window.setTimeout(refresh, report ? 3600000 : 300000);
    }
    void refresh();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [url, attempt]);
  const current = result?.url === url ? result : undefined;
  return {
    visible, show, report: current?.report, failed: !!current && !current.report,
    retry: () => { setResult(undefined); setAttempt(a => a + 1); },
  };
}
export type SnowState = ReturnType<typeof useSnow>;

export function SnowStatus({ snow }: { snow: SnowState }) {
  const date = snow.report?.date;
  if (!date) return snow.failed ? <span>Snow unavailable <button type="button" onClick={snow.retry}>Retry</button></span> : <>Loading snow…</>;
  const stale = Date.now() - Date.parse(date + "T06:00:00Z") > 48 * 3600000;
  return <a href="https://nsidc.org/data/g02158/versions/1" target="_blank" rel="noopener noreferrer"
    title="Daily snow depth estimate at 06:00 UTC. Snow cover counts any modeled depth above zero in roughly 1 km cells.">
    SNODAS est. {date}{stale && " (stale)"}
  </a>;
}

function depth(mm: number, units: UnitSystem) {
  const value = Math.round(mm / (units === "metric" ? 10 : 25.4));
  return mm && !value ? "<1" : String(value);
}
const unit = (units: UnitSystem) => units === "metric" ? "cm" : "in";

export function snowPercent(fraction: number) {
  const percent = 100 * fraction;
  return percent > 0 && percent < 1 ? "<1" : percent > 99 && percent < 100 ? ">99" : Math.round(percent);
}

export function snowText(estimate: SnowEstimate | null | undefined, units: UnitSystem) {
  if (!estimate) return "Snow estimate incomplete";
  return `${snowPercent(estimate.coverage)}% snow cover, ${depth(estimate.meanMm, units)} ${unit(units)} avg depth`;
}

const thresholds = [150, 300, 600, 1200];
const colors = ["#82ddff", "#3299ea", "#2454c5", "#53259e", "#32055d"];
const missing = "#818689";
function snowCanvas(buffer: ArrayBuffer) {
  if (buffer.byteLength !== 2 * width * height) throw Error("Invalid snow grid");
  const grid = new DataView(buffer);
  const canvas = document.createElement("canvas");
  const mercator = (lat: number) => Math.asinh(Math.tan(lat * Math.PI / 180));
  const top = mercator(north), bottom = mercator(south);
  canvas.width = width;
  canvas.height = Math.ceil((top - bottom) * 180 / Math.PI * cellsPerDegree);
  const ctx = canvas.getContext("2d")!;
  const image = ctx.createImageData(width, canvas.height);
  const palette = [...colors, missing].map(hex => parseInt(hex.slice(1), 16));
  // Canvas sources are stretched linearly in Web Mercator, not latitude.
  for (let y = 0; y < canvas.height; y++) {
    const lat = Math.atan(Math.sinh(top + (y + 0.5) / canvas.height * (bottom - top))) * 180 / Math.PI;
    const row = Math.floor((north - lat) * cellsPerDegree);
    for (let x = 0; x < width; x++) {
      const mm = grid.getInt16(2 * (row * width + x));
      if (!mm) continue;
      let bin = mm < 0 ? colors.length : 0;
      while (bin < thresholds.length && mm >= thresholds[bin]!) bin++;
      const rgb = palette[bin]!, offset = 4 * (y * width + x);
      image.data[offset] = rgb >> 16;
      image.data[offset + 1] = (rgb >> 8) & 255;
      image.data[offset + 2] = rgb & 255;
      image.data[offset + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

export function SnowLayer({ map, snow, units }: { map: MapLibreMap | null; snow: SnowState; units: UnitSystem }) {
  const date = snow.visible ? snow.report?.date : undefined;
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  useEffect(() => {
    if (!map || !date) return;
    const controller = new AbortController();
    const { signal } = controller;
    setState("loading");
    void fetch(`/api/snow/${date}/grid`, { signal }).then(async response => {
      if (!response.ok) throw Error("Snow layer unavailable");
      const buffer = await response.arrayBuffer();
      if (signal.aborted) return;
      map.addSource("snow", { type: "canvas", canvas: snowCanvas(buffer), animate: false,
        coordinates: [[west, north], [east, north], [east, south], [west, south]] });
      map.addLayer({ id: "snow", type: "raster", source: "snow",
        paint: { "raster-opacity": 0.62, "raster-resampling": "nearest", "raster-fade-duration": 0 } },
        map.getLayer("road_hiking") ? "road_hiking" : "sections-outline");
      setState("ready");
    }).catch(() => { if (!signal.aborted) setState("error"); });
    return () => {
      controller.abort();
      if (map.getLayer("snow")) map.removeLayer("snow");
      if (map.getSource("snow")) map.removeSource("snow");
    };
  }, [map, date]);
  return <div className="search-area-control snow-control">
    <label><input type="checkbox" checked={snow.visible} onChange={e => snow.show(e.target.checked)} />Show snow depth</label>
    {snow.visible && <>
      <SnowStatus snow={snow} />
      {date && (state === "error" ? <button type="button" onClick={snow.retry}>Retry snow layer</button>
        : state === "loading" ? "Loading map layer…" : <>
          <div className="snow-scale">
            {colors.map((color, i) => <span key={color} style={{ borderColor: color }}>
              {i === 0 ? ">0" : depth(thresholds[i - 1]!, units) + "+"}
            </span>)}
            {unit(units)}
          </div>
          <small>~1 km estimate. Gray means no data.</small>
        </>)}
    </>}
  </div>;
}
