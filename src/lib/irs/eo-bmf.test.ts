import { describe, expect, it, vi } from "vitest";
import { displayNameFromIrs, findIrsRecords, irsFileUrl, irsOrgFields, IrsError, scanBmfLines, splitCsvLine } from "./eo-bmf";

// Real rows from eo_fl.csv (IRS, November 2026), trimmed to the header's 28 columns.
const HEADER =
  "EIN,NAME,ICO,STREET,CITY,STATE,ZIP,GROUP,SUBSECTION,AFFILIATION,CLASSIFICATION,RULING,DEDUCTIBILITY,FOUNDATION,ACTIVITY,ORGANIZATION,STATUS,TAX_PERIOD,ASSET_CD,INCOME_CD,FILING_REQ_CD,PF_FILING_REQ_CD,ACCT_PD,ASSET_AMT,INCOME_AMT,REVENUE_AMT,NTEE_CD,SORT_NAME";
const ROWS = [
  "000260049,CORINTH BAPTIST CHURCH,,PO BOX 92,HOSFORD,FL,32334-0092,2024,03,9,7200,196908,1,10,059029000,5,01,,0,0,06,0,12,,,,,",
  "010483770,MISSING CHILDREN ALERT PROGRAM,% ROBERT SILVER,127 LAKE CAROL DR,ROYAL PLM BCH,FL,33411-2144,0000,03,3,1560,202509,1,16,327000000,1,01,202506,0,0,02,0,06,0,0,0,P43,",
  "590774235,HUMANE SOCIETY OF THE TREASURE COAST INC,,4100 SW LEIGHTON FARM AVE,PALM CITY,FL,34990-5623,0000,03,3,4000,197310,1,15,350000000,1,01,202509,8,7,01,0,09,12342014,9055761,4052189,D200,",
];
const FILE = [HEADER, ...ROWS].join("\r\n") + "\r\n";

function streamOf(text: string, chunk = 37): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(text);
  let i = 0;
  return new ReadableStream({
    pull(controller) {
      if (i >= bytes.length) return controller.close();
      controller.enqueue(bytes.slice(i, i + chunk));
      i += chunk;
    },
  });
}

describe("irsFileUrl", () => {
  it("builds the state file URL from a state code only", () => {
    expect(irsFileUrl("FL")).toBe("https://www.irs.gov/pub/irs-soi/eo_fl.csv");
    expect(irsFileUrl("fl")).toBe("https://www.irs.gov/pub/irs-soi/eo_fl.csv");
    expect(irsFileUrl("Florida")).toBeNull();
    expect(irsFileUrl("../x")).toBeNull();
    expect(irsFileUrl("ZZ")).toBeNull();
  });
});

describe("splitCsvLine", () => {
  it("splits plain and quoted fields", () => {
    expect(splitCsvLine("a,,c")).toEqual(["a", "", "c"]);
    expect(splitCsvLine('1,"SMITH, JONES ""AND"" CO",x')).toEqual(["1", 'SMITH, JONES "AND" CO', "x"]);
  });
});

describe("scanBmfLines", () => {
  it("finds the EINs asked for and reads name, city (IRS short forms expanded), state and 5-digit ZIP", async () => {
    const found = await scanBmfLines([HEADER, ...ROWS], ["010483770", "590774235", "999999999"]);
    expect(found.get("010483770")).toEqual({
      ein: "010483770",
      legalName: "MISSING CHILDREN ALERT PROGRAM",
      city: "Royal Palm Beach",
      state: "FL",
      zip: "33411",
      subsection: "03",
    });
    expect(found.get("590774235")?.city).toBe("Palm City");
    expect(found.has("999999999")).toBe(false);
  });

  it("refuses a file with an unexpected header", async () => {
    await expect(scanBmfLines(["A,B,C", ROWS[0]], ["000260049"])).rejects.toBeInstanceOf(IrsError);
  });
});

describe("findIrsRecords", () => {
  it("streams the state's file and returns the matches", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(streamOf(FILE)));
    const found = await findIrsRecords("FL", ["590774235"], { fetch: fetchMock });
    expect(String(fetchMock.mock.calls[0][0])).toBe("https://www.irs.gov/pub/irs-soi/eo_fl.csv");
    expect((fetchMock.mock.calls[0][1] as RequestInit).cache).toBe("no-store");
    expect(found.get("590774235")?.legalName).toBe("HUMANE SOCIETY OF THE TREASURE COAST INC");
  });

  it("throws IrsError when the IRS can't be reached or answers with an error", async () => {
    const down = vi.fn<typeof fetch>(async () => {
      throw new TypeError("fetch failed");
    });
    await expect(findIrsRecords("FL", ["590774235"], { fetch: down })).rejects.toBeInstanceOf(IrsError);
    const missing = vi.fn<typeof fetch>(async () => new Response("no", { status: 404 }));
    await expect(findIrsRecords("FL", ["590774235"], { fetch: missing })).rejects.toBeInstanceOf(IrsError);
  });

  it("doesn't download anything for an invalid state or no valid EINs", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    await expect(findIrsRecords("Florida", ["590774235"], { fetch: fetchMock })).rejects.toBeInstanceOf(IrsError);
    expect((await findIrsRecords("FL", ["12-3"], { fetch: fetchMock })).size).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("displayNameFromIrs and irsOrgFields", () => {
  it("turns the capitalized legal name into a readable name", () => {
    expect(displayNameFromIrs("HUMANE SOCIETY OF THE TREASURE COAST INC")).toBe("Humane Society of the Treasure Coast Inc");
    expect(displayNameFromIrs("AGAINST MALARIA FOUNDATION USA")).toBe("Against Malaria Foundation USA");
    expect(displayNameFromIrs("THE LORD'S PLACE INC")).toBe("The Lord's Place Inc");
    expect(displayNameFromIrs("BOYS & GIRLS CLUBS OF PALM BEACH COUNTY")).toBe("Boys & Girls Clubs of Palm Beach County");
  });

  it("gives the name and address columns, or the name only when an admin entered the address", async () => {
    const record = (await scanBmfLines([HEADER, ...ROWS], ["010483770"])).get("010483770");
    if (!record) throw new Error("fixture");
    expect(irsOrgFields(record)).toEqual({
      name: "Missing Children Alert Program",
      locationCity: "Royal Palm Beach",
      locationState: "FL",
      locationZip: "33411",
      locationCountry: "US",
    });
    expect(irsOrgFields(record, { keepLocation: true })).toEqual({ name: "Missing Children Alert Program" });
  });
});
