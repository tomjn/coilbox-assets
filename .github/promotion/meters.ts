/**
 * The meters the hub reports, and the alert the daily sweep raises from them
 * (tomjn/coilbox-hub#113).
 *
 * The hub reads the numbers (`Meters.php` in the hub) and answers them at
 * `/api/v1/promotion/meters`. Each meter says how its number was arrived at:
 *
 * - `counted`, measured by the hub
 * - `estimated`, worked out from something that only partly describes it
 * - `dashboard`, not measurable by the hub at all, reported with no number
 *
 * {@link headroomAlerts} is the warning, and the channel is a scheduled job
 * exiting non-zero. It is the only alerting this project has: a failed GitHub
 * Actions run emails the repository owner, and nothing else here can reach
 * anybody.
 */

/**
 * How full a counted meter has to be before the daily job starts failing.
 *
 * One fraction for every meter rather than a number each. They are all "this
 * ends badly at 100%", and a separate threshold per meter would be more numbers
 * to defend and keep in step. The hub's allowances page uses the same fraction.
 */
export const METER_ALERT_FRACTION = 0.75;

export type MeterBasis = "counted" | "estimated" | "dashboard";

/** Every meter is in bytes. */
export interface Meter {
  name: string;
  basis: MeterBasis;
  /** Null on a `dashboard` meter, which is the whole of what makes it one. */
  used: number | null;
  allowance: number;
  /** What the number is, and what it leaves out. Rendered next to it: a basis
   *  that is not on the screen is a basis nobody reads. */
  note: string;
}

/**
 * One class of picture in the durable tier.
 *
 * The breakdown #113 asks for instead of a total. Buildpics are negligible and
 * the map corpus is fixed at about 3,575, so renders are the only class that can
 * move, and a total that is growing says nothing about which one did.
 */
export interface DurableClass {
  /** `buildpic`, `render`, or one of the four map variants. */
  name: string;
  objects: number;
  bytes: number;
}

export interface MeterReport {
  meters: Meter[];
  durable: DurableClass[];
  /** When it was read, so a page that is left open says so. */
  at: string;
}

/** How full a meter is, or null when nothing measured it. */
export function headroom(meter: Meter): number | null {
  return meter.used === null ? null : meter.used / meter.allowance;
}

/**
 * The meters that have run out of room, as lines to print.
 *
 * Only the ones with a number behind them. A `dashboard` meter cannot alert,
 * and pretending otherwise by alerting on the constant would be the exact
 * dishonesty this file is arranged to avoid.
 *
 * Empty on an ordinary day, so the job that prints these stays quiet and a job
 * with something to say does not.
 */
export function headroomAlerts(report: MeterReport): string[] {
  return report.meters
    .filter((meter) => {
      const full = headroom(meter);
      return full !== null && full >= METER_ALERT_FRACTION;
    })
    .map(
      (meter) =>
        `${meter.name}: ${formatBytes(meter.used ?? 0)} of ${formatBytes(meter.allowance)}, which is past ` +
        `${Math.round(METER_ALERT_FRACTION * 100)}% of the allowance.`,
    );
}

/** A byte count somebody can read at a glance. Binary units, because that is
 *  what both allowances are expressed in. */
export function formatBytes(bytes: number): string {
  const units = ["B", "KiB", "MiB", "GiB"];
  let value = bytes;
  let at = 0;
  while (value >= 1024 && at < units.length - 1) {
    value /= 1024;
    at++;
  }
  return `${at === 0 ? value : value.toFixed(1)} ${units[at]}`;
}
