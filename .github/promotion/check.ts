/**
 * Checks on what the hub answers, made before the job acts on any of it.
 *
 * The hub is in another repository and changes on its own schedule. A field
 * that is renamed, dropped or changes type there must stop this job loudly at
 * the first request, rather than reach a path, a commit or a deletion as
 * `undefined`. Each check names the route and the field, so a red run says
 * what changed.
 *
 * Extra fields are allowed, so the hub can add to an answer without a release
 * here. `hub-php/tests/Feature/Promotion/PromotionApiTest.php` in
 * tomjn/coilbox-hub pins the same shapes from the other side.
 */

type Check = (value: unknown) => boolean;

export const str: Check = (value) => typeof value === "string";
export const strOrNull: Check = (value) => value === null || typeof value === "string";
export const count: Check = (value) => Number.isSafeInteger(value) && (value as number) >= 0;
export const bool: Check = (value) => typeof value === "boolean";
export const finite: Check = (value) => typeof value === "number" && Number.isFinite(value);
export const finiteOrNull: Check = (value) => value === null || finite(value);
export const oneOf =
  (...allowed: string[]): Check =>
  (value) =>
    typeof value === "string" && allowed.includes(value);

function describe(value: unknown): string {
  const text = JSON.stringify(value);
  return text === undefined ? "missing" : text.length > 80 ? `${text.slice(0, 80)}...` : text;
}

/** An object with every field in `shape`, each passing its check. */
export function record<T>(value: unknown, shape: Record<string, Check>, what: string): T {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`The hub's answer for ${what} is ${describe(value)}, not an object.`);
  }
  const fields = value as Record<string, unknown>;
  for (const [key, check] of Object.entries(shape)) {
    if (!(key in fields) || !check(fields[key])) {
      throw new Error(`The hub's answer for ${what} has ${key} ${describe(fields[key])}.`);
    }
  }
  return value as T;
}

/** A list, each item checked by `item`. */
export function list<T>(value: unknown, item: (value: unknown, what: string) => T, what: string): T[] {
  if (!Array.isArray(value)) {
    throw new Error(`The hub's answer for ${what} is ${describe(value)}, not a list.`);
  }
  return value.map((entry, at) => item(entry, `${what}[${at}]`));
}

/** A list of records of one shape. */
export const records = <T>(value: unknown, shape: Record<string, Check>, what: string): T[] =>
  list(value, (entry, where) => record<T>(entry, shape, where), what);

/** A list of strings. */
export const strings = (value: unknown, what: string): string[] =>
  list(
    value,
    (entry, where) => {
      if (typeof entry !== "string") throw new Error(`The hub's answer for ${where} is ${describe(entry)}.`);
      return entry;
    },
    what,
  );

/** One field off a wrapper object, such as `{ "settled": 2 }`. */
export function field<T>(value: unknown, key: string, check: Check, what: string): T {
  return record<Record<string, T>>(value, { [key]: check }, what)[key];
}

/**
 * Whether a path is one this job may write to or delete from the checkout.
 *
 * The checkout is also where this job's own code lives, so a path from the hub
 * that reached `.github` would change what the next run executes. Only the
 * four folders the tier publishes, and nothing that could climb out of them.
 */
export function isTierPath(path: string): boolean {
  const parts = path.split("/");
  return (
    ["units", "maps", "factions", "games"].includes(parts[0]) &&
    parts.length >= 3 &&
    parts.every((part) => part !== "" && part !== "." && part !== ".." && !/[\\\0]/.test(part))
  );
}
