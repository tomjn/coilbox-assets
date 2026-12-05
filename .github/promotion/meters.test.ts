import { expect, test } from "bun:test";
import { formatBytes, headroom, headroomAlerts } from "./meters";

/**
 * The meter alert (tomjn/coilbox-hub#113).
 *
 * The claim worth testing is honesty rather than arithmetic: a meter the hub
 * cannot measure comes back with no figure, and it must not be able to raise or
 * clear an alert. A dashboard-only meter read as 0% would look like headroom,
 * which is the one wrong answer here.
 */

const NOW = new Date("2026-08-14T12:00:00.000Z");

test("nothing measurable is nothing to alert on, and nothing to reassure with either", () => {
  expect(
    headroom({
      name: "x",
      basis: "dashboard",
      used: null,
      allowance: 100,
      note: "",
    }),
  ).toBeNull();

  expect(
    headroomAlerts({
      at: NOW.toISOString(),
      durable: [],
      meters: [
        { name: "unmeasured", basis: "dashboard", used: null, allowance: 100, note: "" },
        { name: "roomy", basis: "counted", used: 10, allowance: 100, note: "" },
      ],
    }),
  ).toEqual([]);
});

test("a counted meter three quarters full fails the run that reads it", () => {
  const alerts = headroomAlerts({
    at: NOW.toISOString(),
    durable: [],
    meters: [
      { name: "bucket", basis: "counted", used: 1536, allowance: 2048, note: "" },
      { name: "roomy", basis: "counted", used: 1535, allowance: 2048, note: "" },
    ],
  });

  expect(alerts).toEqual(["bucket: 1.5 KiB of 2.0 KiB, which is past 75% of the allowance."]);
});

test("bytes are read at a glance in the units the allowances are written in", () => {
  expect(formatBytes(512)).toBe("512 B");
  expect(formatBytes(1024)).toBe("1.0 KiB");
  expect(formatBytes(1024 * 1024 * 1024)).toBe("1.0 GiB");
});
