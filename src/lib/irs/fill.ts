// "Fill from IRS records": sets our stored name and city/state/ZIP from the
// IRS exempt-organization file (./eo-bmf.ts), for organizations whose data
// used to come from Every.org. Each state's file is read once per run,
// however many organizations are in that state. An address an admin entered
// by hand (locationManual) is kept; the name is always the IRS one.
//
// Free of database and network so it's unit-tested; the admin Server
// Actions supply `lookup` and `save`.
import { IrsError, irsOrgFields, type IrsRecord } from "./eo-bmf";

export type IrsCandidate = {
  id: string;
  ein: string;
  /** Which state's file to search: the stored state, or a hint. Null: we don't know. */
  state: string | null;
  locationManual: boolean;
};

export type IrsUpdate = ReturnType<typeof irsOrgFields> & { irsCheckedAt: Date };

export type IrsFillSummary = {
  filled: number;
  /** Not in the IRS file of the state we searched. */
  notFound: number;
  /** No state to search (an admin picks one on the organization's page). */
  noState: number;
  /** States whose file couldn't be read this time. */
  failedStates: string[];
  /** Not tried because the run ran out of time; run it again. */
  left: number;
};

type FillOptions = {
  candidates: readonly IrsCandidate[];
  lookup: (state: string, eins: string[]) => Promise<Map<string, IrsRecord>>;
  save: (id: string, data: IrsUpdate) => Promise<void>;
  now?: () => Date;
  /** Don't start another state's file after this long. */
  timeBudgetMs?: number;
};

export async function fillFromIrs({ candidates, lookup, save, now = () => new Date(), timeBudgetMs = 45_000 }: FillOptions): Promise<IrsFillSummary> {
  const summary: IrsFillSummary = { filled: 0, notFound: 0, noState: 0, failedStates: [], left: 0 };
  const byState = new Map<string, IrsCandidate[]>();
  for (const org of candidates) {
    if (!org.state) {
      summary.noState++;
      continue;
    }
    const state = org.state.toUpperCase();
    byState.set(state, [...(byState.get(state) ?? []), org]);
  }

  const startedAt = now().getTime();
  for (const [state, orgs] of byState) {
    if (now().getTime() - startedAt > timeBudgetMs) {
      summary.left += orgs.length;
      continue;
    }
    let records: Map<string, IrsRecord>;
    try {
      records = await lookup(state, orgs.map((o) => o.ein));
    } catch (error) {
      if (!(error instanceof IrsError)) throw error;
      summary.failedStates.push(state);
      continue;
    }
    for (const org of orgs) {
      const record = records.get(org.ein);
      if (!record) {
        summary.notFound++;
        continue;
      }
      await save(org.id, { ...irsOrgFields(record, { keepLocation: org.locationManual }), irsCheckedAt: now() });
      summary.filled++;
    }
  }
  return summary;
}
