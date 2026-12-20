import { describe, expect, it, vi } from "vitest";
import { BLIPBIRD_BASE, LEGACY_X_BASE, xOriginChanged } from "../../shared/x-source";
import { xSource, __resetXCache } from "./sources/x-source";
import { fetchWithTimeout } from "./util";
import { addXUsage, beginCycle, readBudget } from "./budget";

const stored = new Map<string, string>();
vi.mock("../db", () => ({
  getGlobalApiKeyByName: async () => ({ apiKey: "new-key", baseUrl: BLIPBIRD_BASE + "/" }),
  getSysConfig: async (key: string) => stored.get(key),
  setSysConfig: async (key: string, value: string) => { stored.set(key, value); },
}));
vi.mock("./util", () => ({
  log: { info: vi.fn(), warn: vi.fn() },
  keywordMatchesText: () => true,
  fetchWithTimeout: vi.fn(),
}));

describe("X source migration", () => {
  it("requires a fresh credential for a different origin in either direction", () => {
    expect(xOriginChanged(null, BLIPBIRD_BASE)).toBe(true);
    expect(xOriginChanged(BLIPBIRD_BASE, LEGACY_X_BASE)).toBe(true);
    expect(xOriginChanged(LEGACY_X_BASE, BLIPBIRD_BASE + ".example")).toBe(true);
    expect(xOriginChanged(BLIPBIRD_BASE, BLIPBIRD_BASE + "/")).toBe(false);
    expect(xOriginChanged(BLIPBIRD_BASE, null)).toBe(false);
  });

  it("counts full pages once, including after a restart, and resets both counters", async () => {
    await beginCycle();
    addXUsage(10);
    addXUsage(50, 40);
    await beginCycle();
    expect((await readBudget()).x).toMatchObject({ used: 60, estUsd: 0.015 });
    stored.set("monitor_counters_month", "2000-01");
    expect((await readBudget()).x).toMatchObject({ used: 0, estUsd: 0 });
  });
});

it("sends only the selected key and charges each whole page once before filtering", async () => {
  stored.clear();
  __resetXCache();
  await beginCycle();
  const request = vi.mocked(fetchWithTimeout);
  request.mockResolvedValueOnce(Response.json({ data: { tweets: [{ id: "1", text: "timeline" }] } }))
    .mockImplementation(async () => Response.json({ tweets: [{ id: "2", text: "low engagement" }] }));
  await xSource.search("TRON");
  await xSource.search("TRX");
  expect(request).toHaveBeenCalledTimes(3);
  for (const [url, options] of request.mock.calls) {
    expect(new URL(url).origin).toBe(BLIPBIRD_BASE);
    expect(new Headers(options?.headers).get("x-api-key")).toBe("new-key");
    expect(options?.redirect).toBe("error");
  }
  const usage = (await readBudget()).x;
  expect(usage.used).toBe(3);
  expect(usage.estUsd).toBeCloseTo(0.0008, 8);
  expect(usage.usdPerTweet).toBeCloseTo(0.0008 / 3, 8);
});

it("persists empty page minimums without consuming tweet limits or charging failed pages", async () => {
  stored.clear();
  __resetXCache();
  await beginCycle();
  vi.mocked(fetchWithTimeout)
    .mockResolvedValueOnce(Response.json({ data: { tweets: [] } }))
    .mockResolvedValueOnce(Response.json({ tweets: [] }))
    .mockResolvedValueOnce(Response.json({ status: "error", tweets: [] }));
  await xSource.search("TRON");
  await beginCycle();
  expect((await readBudget()).x).toMatchObject({ used: 0, estUsd: 0.0005 });
  stored.set("monitor_counters_month", "2000-01");
  expect((await readBudget()).x).toMatchObject({ used: 0, estUsd: 0 });
});
