import { describe, expect, it } from "vitest";

import { isActive } from "./nav";

describe("isActive", () => {
  it("marks / active only on the exact root path", () => {
    expect(isActive("/", "/")).toBe(true);
    expect(isActive("/", "/dashboards")).toBe(false);
    expect(isActive("/", "/overview")).toBe(false);
  });

  it("marks /dashboards active on the landing and every dashboard page", () => {
    expect(isActive("/dashboards", "/dashboards")).toBe(true);
    expect(isActive("/dashboards", "/dashboards/metax-gpu")).toBe(true);
    expect(isActive("/dashboards", "/dashboards/inference-service-dashboard")).toBe(true);
    expect(
      isActive("/dashboards", "/dashboards/kubernetes-node-resources-overview"),
    ).toBe(true);
    expect(isActive("/dashboards", "/")).toBe(false);
  });

  it("marks /inference-services active, but never other placeholder modules", () => {
    expect(isActive("/inference-services", "/inference-services")).toBe(true);
    expect(isActive("/inference-services", "/inference-services/svc-a")).toBe(true);
    expect(isActive("/dev-environments", "/dev-environments")).toBe(true);
    expect(isActive("/cubepilot", "/cubepilot")).toBe(true);
    expect(isActive("/dev-environments", "/dashboards")).toBe(false);
    expect(isActive("/devenv", "/dashboards")).toBe(false);
    expect(isActive("/playground", "/inference-services")).toBe(false);
  });

  it("marks /data-spaces active on the list and on every space inside it", () => {
    // A space is a nested route (/data-spaces/<namespace>/<name>); the nav entry
    // belongs to the whole subtree, not only to its landing page.
    expect(isActive("/data-spaces", "/data-spaces")).toBe(true);
    expect(isActive("/data-spaces", "/data-spaces/research-a/data-7c91f2")).toBe(true);
    expect(isActive("/data-spaces", "/dev-environments")).toBe(false);
  });
});
