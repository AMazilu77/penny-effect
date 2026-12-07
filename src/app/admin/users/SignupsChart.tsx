// Signups per day for the last 30 days, to spot bot bursts (D-030).
// Server-rendered, no chart library: one column per day, each a link that
// filters the list to that day. Hover or keyboard focus shows the day and
// count; a burst day is drawn in the warning color AND marked with "!" and
// listed in words, so it never relies on color alone. A table view follows.
import Link from "next/link";
import { BURST_FACTOR, BURST_MIN, type SignupDay } from "@/lib/admin-users";

const shortDate = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

const plural = (n: number) => `${n} signup${n === 1 ? "" : "s"}`;

export function SignupsChart({ days, hrefFor }: { days: SignupDay[]; hrefFor: (day: string) => string }) {
  const max = Math.max(1, ...days.map((d) => d.count));
  const total = days.reduce((sum, d) => sum + d.count, 0);
  const bursts = days.filter((d) => d.burst);
  const ticks = [0, Math.floor((days.length - 1) / 2), days.length - 1];

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">
        {plural(total)} in the last {days.length} days (New York time). A day is marked{" "}
        <span className="font-semibold text-warn">!</span> when it has at least {BURST_MIN} signups and at least {BURST_FACTOR}× a
        typical day. Select a day to list who signed up.
      </p>

      <div className="flex gap-2">
        {/* Value axis: just the top value and zero, recessive. */}
        <div className="flex h-36 flex-col justify-between text-right text-xs text-muted" aria-hidden="true">
          <span>{max}</span>
          <span>0</span>
        </div>
        <div className="min-w-0 flex-1">
          <ol aria-label="Signups per day" className="flex h-36 items-end gap-[2px] border-b border-line">
            {days.map((d) => {
              const label = `${shortDate(d.day)}: ${plural(d.count)}${d.burst ? ", possible burst" : ""}`;
              const height = d.count === 0 ? 0 : Math.max(4, Math.round((d.count / max) * 128));
              return (
                <li key={d.day} className="group relative flex h-full min-w-0 flex-1 justify-center">
                  {/* The whole column is the hit target, bigger than the bar. */}
                  <Link
                    href={hrefFor(d.day)}
                    aria-label={label}
                    className="flex h-full w-full flex-col items-center justify-end rounded-sm focus-visible:outline-2 focus-visible:outline-focus"
                  >
                    {d.burst && (
                      <span aria-hidden="true" className="mb-0.5 text-xs font-bold leading-none text-warn">
                        !
                      </span>
                    )}
                    <span
                      aria-hidden="true"
                      style={{ height }}
                      className={`block w-full max-w-6 rounded-t-[4px] ${d.burst ? "bg-warn" : "bg-primary/70 group-hover:bg-primary"}`}
                    />
                  </Link>
                  <span
                    role="tooltip"
                    className="pointer-events-none absolute bottom-full z-10 mb-1 hidden whitespace-nowrap rounded-control border bg-card px-2 py-1 text-xs text-fg shadow-sm group-focus-within:block group-hover:block"
                  >
                    {label}
                  </span>
                </li>
              );
            })}
          </ol>
          <div className="mt-1 flex justify-between text-xs text-muted" aria-hidden="true">
            {ticks.map((i) => (
              <span key={i}>{days[i] ? shortDate(days[i].day) : ""}</span>
            ))}
          </div>
        </div>
      </div>

      {bursts.length > 0 ? (
        <p className="rounded-control border border-warn bg-warn-soft p-2 text-sm text-warn">
          <span className="font-semibold">Possible bursts:</span>{" "}
          {bursts.map((d, i) => (
            <span key={d.day}>
              {i > 0 && ", "}
              <Link href={hrefFor(d.day)} className="font-semibold underline">
                {shortDate(d.day)} ({plural(d.count)})
              </Link>
            </span>
          ))}
          . Look for look-alike names or emails, then disable accounts that are clearly bots.
        </p>
      ) : (
        <p className="text-sm text-muted">No burst days in this window.</p>
      )}

      <details className="text-sm">
        <summary className="cursor-pointer font-semibold text-link">Show as a table</summary>
        <table className="mt-2 w-full max-w-sm text-left">
          <thead>
            <tr className="border-b">
              <th className="py-1 font-semibold">Day</th>
              <th className="py-1 text-right font-semibold">Signups</th>
            </tr>
          </thead>
          <tbody>
            {[...days].reverse().map((d) => (
              <tr key={d.day} className="border-b border-line/50">
                <td className="py-1">
                  {shortDate(d.day)}
                  {d.burst && <span className="ms-1 font-semibold text-warn">! burst</span>}
                </td>
                <td className="py-1 text-right tabular-nums">{d.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
