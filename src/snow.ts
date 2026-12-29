import { horizontalDistance } from "./grade.js";
import type { Position } from "./model.js";

// Western crop of the masked SNODAS grid. Coordinates are outer pixel edges.
export const cellsPerDegree = 120;
export const west = -14968 / cellsPerDegree, north = 50;
export const width = 1120, height = 1800;
export const south = north - height / cellsPerDegree, east = west + width / cellsPerDegree;
export type SnowEstimate = { coverage: number; longest: number; meanMm: number };
export type SnowReport = { date: string; routes?: Record<string, SnowEstimate | null> };
export type SnowPreference = "any" | "prefer" | "avoid";

export function compareSnow(a: SnowEstimate | null | undefined, b: SnowEstimate | null | undefined, preference: SnowPreference) {
  if (preference === "any") return 0;
  if (!a || !b) return Number(!a) - Number(!b);
  return preference === "prefer"
    ? b.longest - a.longest || b.coverage - a.coverage || b.meanMm - a.meanMm
    : a.coverage - b.coverage || a.meanMm - b.meanMm;
}

type Span = { meters: number; mm: number };
export function snowSpans(points: Position[], grid: DataView): Span[] {
  const spans: Span[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!;
    const distance = horizontalDistance(a, b);
    if (!distance) continue;
    const x = (a[0] - west) * cellsPerDegree, y = (north - a[1]) * cellsPerDegree;
    const dx = (b[0] - a[0]) * cellsPerDegree, dy = (a[1] - b[1]) * cellsPerDegree;
    // Split at every pixel boundary so sparse and densely sampled trails agree.
    const cuts = [0, 1];
    function cross(start: number, delta: number) {
      const end = start + delta;
      for (let edge = Math.floor(Math.min(start, end)) + 1; edge < Math.max(start, end); edge++)
        cuts.push((edge - start) / delta);
    }
    cross(x, dx);
    cross(y, dy);
    if (cuts.length > 2) cuts.sort((a, b) => a - b);
    for (let j = 1; j < cuts.length; j++) {
      const t = (cuts[j - 1]! + cuts[j]!) / 2;
      const meters = distance * (cuts[j]! - cuts[j - 1]!);
      if (meters < 1e-7) continue;
      const col = Math.floor(x + t * dx), row = Math.floor(y + t * dy);
      const mm = col < 0 || row < 0 || col >= width || row >= height ? -1
        : grid.getInt16(2 * (row * width + col));
      const last = spans.at(-1);
      if (last?.mm === mm) last.meters += meters;
      else spans.push({ meters, mm });
    }
  }
  return spans;
}

export function estimateSnow(spans: Iterable<Span>): SnowEstimate | null {
  let total = 0, covered = 0, depth = 0, longest = 0, continuous = 0;
  for (const { meters, mm } of spans) {
    if (mm < 0) return null;
    total += meters;
    if (mm > 0) {
      covered += meters;
      depth += meters * mm;
      continuous += meters;
      longest = Math.max(longest, continuous);
    } else continuous = 0;
  }
  return total ? { coverage: covered / total, longest: longest / total, meanMm: depth / total } : null;
}
