// The Every.org display-data layer: success, failures (never thrown), "can't
// receive donations", and the request caching it asks Next.js for.
import { describe, expect, it, vi } from "vitest";
import givedirectly from "./fixtures/nonprofit-givedirectly.json";
import notFound from "./fixtures/nonprofit-not-found.json";
import { createEveryOrgClient, EveryOrgError } from "./client";
import { canReceiveFrom, fetchDetails, fetchManyDetails, type DetailsResult } from "./details";

const KEY = "pk_test_secret";
const GD_ID = givedirectly.data.nonprofit.id;

function clientWith(fetchImpl: typeof fetch) {
  return createEveryOrgClient({ apiKey: KEY, fetch: fetchImpl });
}

function respond(status: number, body: unknown) {
  return vi.fn<typeof fetch>(async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status }));
}

/** The GiveDirectly fixture with some nonprofit fields changed. */
function givedirectlyWith(changes: Record<string, unknown>) {
  return { ...givedirectly, data: { ...givedirectly.data, nonprofit: { ...givedirectly.data.nonprofit, ...changes } } };
}

describe("fetchDetails: success", () => {
  it("returns Every.org's display data, and can-receive from the live answer", async () => {
    const result = await fetchDetails(clientWith(respond(200, givedirectly)), GD_ID);
    expect(result.state).toBe("ok");
    if (result.state !== "ok") return;
    expect(result.details).toMatchObject({
      everyOrgId: GD_ID,
      slug: "givedirectly",
      ein: "271661997",
      name: "GiveDirectly",
      websiteUrl: "https://www.givedirectly.org/",
      canReceiveDonations: true,
      stateHint: "NY",
    });
    expect(result.details.logoUrl).toMatch(/^https:\/\/res\.cloudinary\.com\//);
    expect(result.details.coverImageUrl).toMatch(/^https:\/\/res\.cloudinary\.com\//);
    expect(result.details.description).toContain("cash");
  });

  it("asks Next.js to cache the response for the configured seconds", async () => {
    const fetchMock = respond(200, givedirectly);
    await fetchDetails(clientWith(fetchMock), GD_ID, { revalidate: 3600 });
    const init = fetchMock.mock.calls[0][1] as RequestInit & { next?: { revalidate?: number } };
    expect(init.next).toEqual({ revalidate: 3600 });
    expect(init.cache).toBeUndefined();
  });

  it("asks Every.org every time when caching is 0 (or not given)", async () => {
    for (const options of [{ revalidate: 0 }, {}]) {
      const fetchMock = respond(200, givedirectly);
      await fetchDetails(clientWith(fetchMock), GD_ID, options);
      const init = fetchMock.mock.calls[0][1] as RequestInit & { next?: unknown };
      expect(init.cache).toBe("no-store");
      expect(init.next).toBeUndefined();
    }
  });
});

describe("fetchDetails: failures never throw", () => {
  it("is not-found for a 404", async () => {
    expect(await fetchDetails(clientWith(respond(404, notFound)), "gone")).toEqual({ state: "not-found" });
  });

  it.each([
    ["a server error", respond(500, "oops")],
    ["the rate limit (429)", respond(429, "slow down")],
    ["invalid JSON", respond(200, "<html>")],
    ["an unexpected shape", respond(200, { data: { nonprofit: { id: 1 } } })],
  ])("is unavailable for %s", async (_label, fetchMock) => {
    expect(await fetchDetails(clientWith(fetchMock), GD_ID)).toEqual({ state: "unavailable" });
  });

  it("is unavailable when Every.org can't be reached or times out", async () => {
    const network = vi.fn<typeof fetch>(async () => {
      throw new TypeError("fetch failed https://partners.every.org/v0.2/nonprofit/x?apiKey=pk_test_secret");
    });
    expect(await fetchDetails(clientWith(network), GD_ID)).toEqual({ state: "unavailable" });
    const timeout = vi.fn<typeof fetch>(async () => {
      throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    });
    expect(await fetchDetails(clientWith(timeout), GD_ID)).toEqual({ state: "unavailable" });
  });

  it("is unavailable when the API key is missing", async () => {
    const client = { getNonprofit: vi.fn(async () => Promise.reject(new EveryOrgError("EVERY_ORG_PUBLIC_KEY is not set"))) };
    expect(await fetchDetails(client, GD_ID)).toEqual({ state: "unavailable" });
  });

  it("is not-found for a blank id, without calling Every.org", async () => {
    const fetchMock = respond(200, givedirectly);
    expect(await fetchDetails(clientWith(fetchMock), "  ")).toEqual({ state: "not-found" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("canReceiveFrom (can't-receive)", () => {
  const ok = (changes: Record<string, unknown> = {}) => fetchDetails(clientWith(respond(200, givedirectlyWith(changes))), GD_ID);

  it("is yes when Every.org can accept donations for the EIN we verified", async () => {
    expect(canReceiveFrom(await ok(), "271661997")).toBe("yes");
  });

  it("is no when Every.org says it can't receive donations", async () => {
    const result = await ok({ donationsEnabled: false });
    expect(result.state === "ok" && result.details.canReceiveDonations).toBe(false);
    expect(canReceiveFrom(result, "271661997")).toBe("no");
  });

  it("prefers the documented isDisbursable field when both are sent", async () => {
    expect(canReceiveFrom(await ok({ isDisbursable: false, donationsEnabled: true }), "271661997")).toBe("no");
  });

  it("is no when Every.org now reports a different EIN (not the nonprofit we verified)", async () => {
    expect(canReceiveFrom(await ok({ ein: "11-1111111" }), "271661997")).toBe("no");
  });

  it("is no when Every.org doesn't know it, unknown when Every.org can't be reached", () => {
    expect(canReceiveFrom({ state: "not-found" }, "271661997")).toBe("no");
    expect(canReceiveFrom({ state: "unavailable" }, "271661997")).toBe("unknown");
  });
});

describe("fetchManyDetails", () => {
  it("fetches each id once, at most `concurrency` at a time, and gives every id a result", async () => {
    let running = 0;
    let peak = 0;
    const getOne = vi.fn(async (id: string): Promise<DetailsResult> => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, 5));
      running--;
      if (id === "boom") throw new Error("bug");
      return id === "gone" ? { state: "not-found" } : { state: "unavailable" };
    });
    const ids = ["a", "b", "c", "a", "d", "e", "gone", "boom", "b"];
    const results = await fetchManyDetails(getOne, ids, 3);
    expect(getOne).toHaveBeenCalledTimes(7);
    expect(peak).toBeLessThanOrEqual(3);
    expect(results.get("gone")).toEqual({ state: "not-found" });
    // Even an unexpected error becomes "unavailable" instead of breaking the list.
    expect(results.get("boom")).toEqual({ state: "unavailable" });
    expect(results.size).toBe(7);
  });

  it("does nothing for an empty list", async () => {
    const getOne = vi.fn();
    expect((await fetchManyDetails(getOne, [])).size).toBe(0);
    expect(getOne).not.toHaveBeenCalled();
  });
});
