import { describe, expect, it, vi } from "vitest";
import { IrsError, type IrsRecord } from "./eo-bmf";
import { fillFromIrs, type IrsCandidate, type IrsUpdate } from "./fill";

const NOW = new Date("2026-12-01T12:00:00Z");

const record = (ein: string, state: string, legalName = "PEGGY ADAMS ANIMAL RESCUE LEAGUE OF THE PALM BEACHES INC"): IrsRecord => ({
  ein,
  legalName,
  city: "West Palm Beach",
  state,
  zip: "33409",
  subsection: "03",
});

describe("fillFromIrs", () => {
  it("reads each state's file once and fills name and address", async () => {
    const candidates: IrsCandidate[] = [
      { id: "a", ein: "590624448", state: "FL", locationManual: false },
      { id: "b", ein: "591217451", state: "fl", locationManual: false },
      { id: "c", ein: "131623829", state: "NY", locationManual: false },
    ];
    const lookup = vi.fn(async (state: string, eins: string[]) => new Map(eins.map((e) => [e, record(e, state)])));
    const saved: [string, IrsUpdate][] = [];
    const summary = await fillFromIrs({ candidates, lookup, save: async (id, data) => void saved.push([id, data]), now: () => NOW });

    expect(lookup).toHaveBeenCalledTimes(2);
    expect(lookup).toHaveBeenCalledWith("FL", ["590624448", "591217451"]);
    expect(lookup).toHaveBeenCalledWith("NY", ["131623829"]);
    expect(summary).toEqual({ filled: 3, notFound: 0, noState: 0, failedStates: [], left: 0 });
    expect(saved[0]).toEqual([
      "a",
      {
        name: "Peggy Adams Animal Rescue League of the Palm Beaches Inc",
        locationCity: "West Palm Beach",
        locationState: "FL",
        locationZip: "33409",
        locationCountry: "US",
        irsCheckedAt: NOW,
      },
    ]);
  });

  it("keeps an address an admin entered by hand, but still sets the IRS name", async () => {
    const save = vi.fn(async () => {});
    await fillFromIrs({
      candidates: [{ id: "a", ein: "590624448", state: "FL", locationManual: true }],
      lookup: async (state, eins) => new Map(eins.map((e) => [e, record(e, state)])),
      save,
      now: () => NOW,
    });
    expect(save).toHaveBeenCalledWith("a", { name: "Peggy Adams Animal Rescue League of the Palm Beaches Inc", irsCheckedAt: NOW });
  });

  it("counts organizations not in the file, without a state, and states whose file failed; saves nothing for them", async () => {
    const save = vi.fn(async () => {});
    const summary = await fillFromIrs({
      candidates: [
        { id: "a", ein: "590624448", state: "FL", locationManual: false },
        { id: "b", ein: "000000001", state: "FL", locationManual: false },
        { id: "c", ein: "131623829", state: "NY", locationManual: false },
        { id: "d", ein: "271661997", state: null, locationManual: false },
      ],
      lookup: async (state, eins) => {
        if (state === "NY") throw new IrsError("down");
        return new Map([[eins[0], record(eins[0], state)]]);
      },
      save,
      now: () => NOW,
    });
    expect(summary).toEqual({ filled: 1, notFound: 1, noState: 1, failedStates: ["NY"], left: 0 });
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("stops starting new states when out of time, and says how many are left", async () => {
    let t = 0;
    const summary = await fillFromIrs({
      candidates: [
        { id: "a", ein: "590624448", state: "FL", locationManual: false },
        { id: "b", ein: "131623829", state: "NY", locationManual: false },
        { id: "c", ein: "131623830", state: "NY", locationManual: false },
      ],
      lookup: async (state, eins) => {
        t += 60_000;
        return new Map(eins.map((e) => [e, record(e, state)]));
      },
      save: async () => {},
      now: () => new Date(NOW.getTime() + t),
      timeBudgetMs: 45_000,
    });
    expect(summary).toMatchObject({ filled: 1, left: 2 });
  });

  it("lets unexpected errors through (bugs shouldn't look like an IRS outage)", async () => {
    await expect(
      fillFromIrs({
        candidates: [{ id: "a", ein: "590624448", state: "FL", locationManual: false }],
        lookup: async () => {
          throw new TypeError("bug");
        },
        save: async () => {},
      }),
    ).rejects.toBeInstanceOf(TypeError);
  });
});
