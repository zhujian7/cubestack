import { describe, expect, it } from "vitest";

import { DISPLAY_NAME_MAX } from "./meta";
import { normalizeCreate } from "./validate";

const GOOD = { namespace: "research-a", name: "data-7c91f2", displayName: "实验数据", capacity: "20Gi", type: "container" };

describe("normalizeCreate", () => {
  it("accepts a complete input and trims it", () => {
    const parsed = normalizeCreate({ ...GOOD, namespace: " research-a ", name: " data-7c91f2 " });
    expect(parsed).toEqual({ input: { ...GOOD, namespace: "research-a", name: "data-7c91f2" } });
  });

  it("uses the claim's name when no display name is given", () => {
    const parsed = normalizeCreate({ ...GOOD, displayName: undefined });
    expect("input" in parsed && parsed.input.displayName).toBe("data-7c91f2");
    const blank = normalizeCreate({ ...GOOD, displayName: "   " });
    expect("input" in blank && blank.input.displayName).toBe("data-7c91f2");
  });

  it("refuses a body that is not an object at all", () => {
    expect(normalizeCreate(null)).toEqual({ failure: { code: "requestInvalid" } });
    expect(normalizeCreate("nope")).toEqual({ failure: { code: "requestInvalid" } });
  });

  it("refuses a name the API server would refuse", () => {
    // DNS-1123, the same rule the namespaces route enforces: uppercase, an
    // underscore, a leading dash and a 64-character name all fail it.
    for (const name of ["Data", "data_set", "-data", "data-", "a".repeat(64)]) {
      expect(normalizeCreate({ ...GOOD, name })).toEqual({ failure: { code: "nameInvalid" } });
    }
    expect(normalizeCreate({ ...GOOD, name: "a".repeat(63) })).toHaveProperty("input");
  });

  it("refuses a display name over the bound, naming the bound", () => {
    const tooLong = "x".repeat(DISPLAY_NAME_MAX + 1);
    expect(normalizeCreate({ ...GOOD, displayName: tooLong })).toEqual({
      failure: { code: "displayNameInvalid", params: { max: DISPLAY_NAME_MAX } },
    });
  });

  it("refuses a capacity that is not a quantity the API server can read", () => {
    for (const capacity of ["", "0", "-1Gi", "20 GB", "20Gii", "Gi"]) {
      expect(normalizeCreate({ ...GOOD, capacity })).toEqual({ failure: { code: "capacityInvalid" } });
    }
    for (const capacity of ["20Gi", "1Ti", "500Mi", "1073741824", "1.5Gi"]) {
      expect(normalizeCreate({ ...GOOD, capacity })).toHaveProperty("input");
    }
  });

  it("refuses a type outside the two the platform maps a file owner for", () => {
    expect(normalizeCreate({ ...GOOD, type: "Container" })).toEqual({
      failure: { code: "typeInvalid", params: { types: "container / vm" } },
    });
    expect(normalizeCreate({ ...GOOD, type: "vm" })).toHaveProperty("input");
  });

  it("refuses a namespace that is not a label", () => {
    expect(normalizeCreate({ ...GOOD, namespace: "Research A" })).toEqual({ failure: { code: "namespaceInvalid" } });
  });
});
