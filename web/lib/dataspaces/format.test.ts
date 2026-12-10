import { describe, expect, it } from "vitest";

import { formatAge, formatBytes } from "./format";

describe("formatBytes", () => {
  it("states a size in the unit a reader expects", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(14)).toBe("14 B");
    expect(formatBytes(1024)).toBe("1 KiB");
    expect(formatBytes(1536)).toBe("1.5 KiB");
    expect(formatBytes(2 * 1024 * 1024)).toBe("2 MiB");
    expect(formatBytes(3 * 1024 * 1024 * 1024)).toBe("3 GiB");
  });

  it("keeps one decimal above the byte unit and none at it", () => {
    expect(formatBytes(1023)).toBe("1023 B");
    expect(formatBytes(1024 * 1024 * 1.25)).toBe("1.3 MiB");
  });

  it("does not report a negative or unusable size", () => {
    // A directory reports 0 by the file service's contract; a missing size
    // must not become "-1 B" in a table.
    expect(formatBytes(-1)).toBe("0 B");
    expect(formatBytes(Number.NaN)).toBe("0 B");
  });
});

describe("formatAge", () => {
  const now = Date.parse("2026-12-10T12:00:00Z");

  it("answers hours up to a day and days beyond it", () => {
    expect(formatAge("2026-12-10T11:59:00Z", now)).toBe("<1h");
    expect(formatAge("2026-12-10T09:00:00Z", now)).toBe("3h");
    expect(formatAge("2026-12-07T12:00:00Z", now)).toBe("3d");
  });

  it("answers an em dash when there is no time to show", () => {
    expect(formatAge(null, now)).toBe("—");
  });

  it("does not invent an age for a time it cannot read or one in the future", () => {
    expect(formatAge("not-a-date", now)).toBe("not-a-date");
    expect(formatAge("2026-12-11T12:00:00Z", now)).toBe("2026-12-11T12:00:00Z");
  });
});
