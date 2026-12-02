// IRS Exempt Organizations Business Master File (EO BMF): the public list of
// every tax-exempt organization the IRS recognizes, with its legal name and
// address. Public domain, published monthly as one CSV per state:
//   https://www.irs.gov/pub/irs-soi/eo_<state>.csv   (Florida: ~19 MB)
// Docs: https://www.irs.gov/charities-non-profits/exempt-organizations-business-master-file-extract-eo-bmf
//
// We use it for the name and city/state/ZIP we store for an organization,
// because Every.org's data may not be stored (their terms, 2026-12-01).
// Admin-only (import, "Fill from IRS record"); never in a user's request.
//
// The file has no street-level use for us: we keep city, state and ZIP only.
import { cityName, stateCode } from "@/lib/us-address";

const BASE_URL = "https://www.irs.gov/pub/irs-soi";
const TIMEOUT_MS = 60_000;
/** A state file larger than this is refused (the largest, California, is far below it). */
const MAX_BYTES = 200 * 1024 * 1024;

export class IrsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IrsError";
  }
}

export type IrsRecord = {
  ein: string;
  /** Legal name as the IRS writes it (capitals), e.g. "HUMANE SOCIETY OF THE TREASURE COAST INC". */
  legalName: string;
  /** City with IRS short forms expanded ("WEST PALM BCH" → "West Palm Beach"). */
  city: string;
  state: string;
  /** 5 digits, or null. */
  zip: string | null;
  /** "03" means 501(c)(3). */
  subsection: string | null;
};

/** The IRS file for a state code, or null for anything that isn't a known state/territory code. */
export function irsFileUrl(state: string): string | null {
  const code = stateCode(state);
  return code && code === state.toUpperCase() ? `${BASE_URL}/eo_${code.toLowerCase()}.csv` : null;
}

/** Splits one CSV line. The IRS files don't quote fields today; quoted fields are handled anyway. */
export function splitCsvLine(line: string): string[] {
  const fields: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && field === "") quoted = true;
    else if (ch === ",") {
      fields.push(field);
      field = "";
    } else field += ch;
  }
  fields.push(field);
  return fields;
}

type Columns = { ein: number; name: number; city: number; state: number; zip: number; subsection: number };

function columnsFrom(header: string): Columns {
  const names = splitCsvLine(header.trim()).map((h) => h.trim().toUpperCase());
  const at = (name: string) => names.indexOf(name);
  const cols = { ein: at("EIN"), name: at("NAME"), city: at("CITY"), state: at("STATE"), zip: at("ZIP"), subsection: at("SUBSECTION") };
  if (cols.ein < 0 || cols.name < 0 || cols.city < 0 || cols.state < 0 || cols.zip < 0) {
    throw new IrsError("The IRS file has an unexpected header");
  }
  return cols;
}

function recordFrom(fields: string[], cols: Columns): IrsRecord | null {
  const ein = fields[cols.ein]?.trim();
  const legalName = fields[cols.name]?.trim().replace(/\s+/g, " ");
  const city = fields[cols.city]?.trim();
  const state = stateCode(fields[cols.state]?.trim() ?? "");
  if (!ein || !/^\d{9}$/.test(ein) || !legalName || !city || !state) return null;
  const zip = /^(\d{5})/.exec(fields[cols.zip]?.trim() ?? "")?.[1] ?? null;
  const subsection = cols.subsection >= 0 ? fields[cols.subsection]?.trim() || null : null;
  return { ein, legalName, city: cityName(city), state, zip, subsection };
}

/**
 * Finds the given EINs in the lines of an EO BMF file (header first). Stops
 * as soon as all are found. Pure, so it's tested without the network.
 */
export async function scanBmfLines(lines: AsyncIterable<string> | Iterable<string>, eins: readonly string[]): Promise<Map<string, IrsRecord>> {
  const wanted = new Set(eins);
  const found = new Map<string, IrsRecord>();
  if (wanted.size === 0) return found;
  let cols: Columns | null = null;
  for await (const line of lines) {
    if (!line.trim()) continue;
    if (!cols) {
      cols = columnsFrom(line);
      continue;
    }
    // Cheap check before parsing: the EIN is the first column.
    const ein = line.slice(0, line.indexOf(","));
    if (!wanted.has(ein)) continue;
    const record = recordFrom(splitCsvLine(line), cols);
    if (record) found.set(record.ein, record);
    if (found.size === wanted.size) break;
  }
  return found;
}

/** Splits a stream of text into lines, enforcing a size limit. */
async function* linesOf(body: ReadableStream<Uint8Array>, maxBytes: number): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffered = "";
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) throw new IrsError("The IRS file is larger than expected");
      buffered += decoder.decode(value, { stream: true });
      let newline;
      while ((newline = buffered.indexOf("\n")) >= 0) {
        yield buffered.slice(0, newline).replace(/\r$/, "");
        buffered = buffered.slice(newline + 1);
      }
    }
    buffered += decoder.decode();
    if (buffered) yield buffered;
  } finally {
    // Stop downloading once we have what we need (or on error).
    await reader.cancel().catch(() => {});
  }
}

/**
 * Looks up EINs in one state's IRS file. Throws IrsError when the file can't
 * be read; EINs that aren't in it are simply missing from the result.
 */
export async function findIrsRecords(
  state: string,
  eins: readonly string[],
  { fetch: fetchImpl = fetch, timeoutMs = TIMEOUT_MS }: { fetch?: typeof fetch; timeoutMs?: number } = {},
): Promise<Map<string, IrsRecord>> {
  const url = irsFileUrl(state);
  if (!url) throw new IrsError("Not a US state code");
  const valid = eins.filter((e) => /^\d{9}$/.test(e));
  if (valid.length === 0) return new Map();
  let response: Response;
  try {
    // Never cached by Next.js: the files are far larger than its cache allows.
    response = await fetchImpl(url, { cache: "no-store", signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    throw new IrsError("Could not reach the IRS");
  }
  if (!response.ok || !response.body) throw new IrsError(`The IRS responded ${response.status}`);
  try {
    return await scanBmfLines(linesOf(response.body, MAX_BYTES), valid);
  } catch (error) {
    if (error instanceof IrsError) throw error;
    throw new IrsError("Could not read the IRS file");
  }
}

// Words kept in capitals when a legal name is turned into a display name.
const KEEP_UPPER = new Set(["USA", "US", "U.S.", "U.S.A.", "YMCA", "YWCA", "NAACP", "LLC", "II", "III", "IV", "PTA", "PTO", "PTSA", "AIDS", "HIV", "UNICEF", "NAMI", "ALS"]);
const KEEP_LOWER = new Set(["of", "the", "and", "for", "in", "on", "at", "a", "an", "to", "by", "with", "de", "la"]);

/** "HUMANE SOCIETY OF THE TREASURE COAST INC" → "Humane Society of the Treasure Coast Inc". */
export function displayNameFromIrs(legalName: string): string {
  return legalName
    .split(" ")
    .map((word, i) => {
      if (KEEP_UPPER.has(word)) return word;
      const lower = word.toLowerCase();
      if (i > 0 && KEEP_LOWER.has(lower)) return lower;
      return lower.replace(/(^|[-/.&(])([a-z])/g, (_, sep: string, ch: string) => sep + ch.toUpperCase());
    })
    .join(" ");
}

/** Organization columns from an IRS record: our stored name and address. */
export function irsOrgFields(record: IrsRecord, { keepLocation = false }: { keepLocation?: boolean } = {}) {
  return {
    name: displayNameFromIrs(record.legalName),
    ...(keepLocation
      ? {}
      : { locationCity: record.city, locationState: record.state, locationZip: record.zip, locationCountry: "US" }),
  };
}
