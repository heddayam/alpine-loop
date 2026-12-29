import { expect, it, vi } from "vitest";
import { gzipSync, gunzipSync } from "node:zlib";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { compareSnow, estimateSnow, height, north, snowSpans, west, width } from "../../src/snow.js";
import { depthMember, snowSource } from "../../src/snodas.js";
import { createNetworkFixture, query } from "./network-fixture.js";

it("weighs crossed cells by walking distance including the return, with missing distinct from zero", () => {
  const grid = new DataView(new ArrayBuffer(6));
  grid.setInt16(2, 300);
  grid.setInt16(4, 600);
  const a: [number, number] = [west + 0.5 / 120, north - 0.5 / 120];
  const b: [number, number] = [west + 2.5 / 120, a[1]];
  const walk = () => estimateSnow(snowSpans([a, b, a], grid));
  expect(walk()?.coverage).toBeCloseTo(0.75);
  expect(walk()?.longest).toBeCloseTo(0.75);
  expect(walk()?.meanMm).toBeCloseTo(300);
  grid.setInt16(2, -9999);
  expect(walk()).toBeNull();
  expect(estimateSnow(snowSpans([a, [west - 0.001, a[1]]], grid))).toBeNull();
});

it("prioritizes continuity for snowshoeing and total exposure for avoidance, leaving unknown routes last", () => {
  const continuous = { longest: .6, coverage: .6, meanMm: 300 };
  const patchy = { longest: .4, coverage: .8, meanMm: 100 };
  const bare = { longest: 0, coverage: 0, meanMm: 0 };
  const hikes = [null, patchy, bare, continuous];
  expect(hikes.toSorted((a, b) => compareSnow(a, b, "prefer"))).toEqual([continuous, patchy, bare, null]);
  expect(hikes.toSorted((a, b) => compareSnow(a, b, "avoid"))).toEqual([bare, continuous, patchy, null]);
  expect(compareSnow(null, continuous, "any")).toBe(0);
});

it("reads only the dated depth product across chunk boundaries, skipping water equivalent and tar padding", async () => {
  function entry(code: number) {
    const header = Buffer.alloc(512);
    header.write(`us_ssmv1${code}tS__T0001TTNATS2026122805HP001.dat.gz`);
    header.write("00000000004", 124);
    const payload = Buffer.alloc(512);
    payload.write(String(code));
    return Buffer.concat([header, payload]);
  }
  const archive = Buffer.concat([entry(1034), entry(1036)]);
  const stream = (end: number) => new ReadableStream<Uint8Array>({
    start(controller) {
      for (let i = 0; i < end; i += 37) controller.enqueue(archive.subarray(i, Math.min(i + 37, end)));
      controller.close();
    },
  });
  expect((await depthMember(stream(archive.length), "20261228")).toString()).toBe("1036");
  await expect(depthMember(stream(1538), "20261228")).rejects.toThrow(/Truncated/);
});

it("shares downloads, tolerates publication lag over a year boundary and retires expired snow", async () => {
  let clock = Date.parse("2027-01-01T08:00Z");
  const load = vi.fn(async (date: string) => date === "2026-12-31"
    ? { date, grid: new DataView(new ArrayBuffer(0)), compressed: Buffer.alloc(0) } : undefined);
  const source = snowSource(load, () => clock);
  const pair = await Promise.all([source(), source()]);
  expect(pair.map(item => item?.date)).toEqual(["2026-12-31", "2026-12-31"]);
  expect(load).toHaveBeenCalledTimes(2);
  clock += 2 * 86400000;
  expect(await source()).toBeUndefined();
});

it("refreshes estimates for a saved job without changing its results, even if the feed disappears", async () => {
  const { createApp } = await import("../../dist/server/server.js");
  const { directory } = await createNetworkFixture();
  const raw = Buffer.alloc(width * height * 2);
  const grid = new DataView(raw.buffer, raw.byteOffset, raw.length);
  let date = "2026-12-27";
  const app = await createApp(directory, undefined, join(directory, "jobs"), {}, {},
    async () => date ? { date, grid, compressed: gzipSync(raw) } : undefined);
  try {
    const job = (await app.inject({ method: "POST", url: "/api/jobs", payload: query })).json();
    const url = "/api/jobs/" + job.id;
    await vi.waitFor(async () => expect((await app.inject(url)).json().status).toBe("completed"), { timeout: 5000 });
    const before = (await app.inject(url + "/locations")).body;
    const id = JSON.parse(before)[0].id;
    const current = async () => (await app.inject(url + "/snow")).json().routes[id];
    expect((await current()).coverage).toBe(0);
    raw.fill(Buffer.from([1, 44]));
    date = "2026-12-28";
    expect((await current()).meanMm).toBeCloseTo(300);
    expect((await app.inject("/api/snow/2026-12-27/grid")).statusCode).toBe(409);
    const image = await app.inject("/api/snow/2026-12-28/grid");
    expect(gunzipSync(image.rawPayload).equals(raw)).toBe(true);
    date = "";
    expect((await app.inject(url + "/snow")).statusCode).toBe(503);
    expect((await app.inject(url + "/locations")).body).toEqual(before);
  } finally {
    await app.close();
    await rm(directory, { recursive: true, force: true });
  }
});
