import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { dictionaries } from "@/lib/i18n/dictionaries";

import { DataSpacesPage } from "./DataSpacesPage";

// The test files avoid JSX: tsconfig sets jsx: "preserve" (for Next), which
// vitest's import-analysis cannot transform.

const zh = dictionaries["zh-CN"];

function ok(body: unknown) {
  return { ok: true, status: 200, json: async () => body };
}

function refuse(status: number, body: unknown) {
  return { ok: false, status, json: async () => body };
}

function space(name: string, extra: Record<string, unknown> = {}) {
  return {
    name,
    namespace: "research-a",
    uid: `uid-${name}`,
    displayName: name,
    type: "container",
    requestedStorage: "20Gi",
    phase: "Bound",
    createdAt: "2026-12-01T06:00:00Z",
    ...extra,
  };
}

/** The BFF as the page sees it: namespaces, then the listing of one namespace. */
function stubApi(spaces: unknown[], listFailure?: { status: number; body: unknown }) {
  // The stub answers by URL and takes no parameters of its own, so the calls it
  // records are typed empty; the assertion below knows the signature.
  const fetch_ = vi.fn(async (url: string) => {
    if (url.includes("/api/namespaces")) return ok({ namespaces: ["research-a"], default: "research-a" });
    if (url.includes("/api/data-spaces?")) return listFailure ? refuse(listFailure.status, listFailure.body) : ok({ spaces });
    if (url.includes("/api/data-spaces")) return ok({ space: space("data-1") });
    throw new Error(`unexpected request: ${url}`);
  });
  vi.stubGlobal("fetch", fetch_);
  return fetch_;
}

function setInput(el: HTMLInputElement, value: string): void {
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
    setter.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function button(root: ParentNode, odId: string): HTMLElement {
  return root.querySelector(`[data-od-id="${odId}"]`) as HTMLElement;
}

describe("data spaces list", () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("cubestack-locale", "zh-CN");
    document.documentElement.dataset.locale = "zh-CN";
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
  });

  async function render(spaces: unknown[], listFailure?: { status: number; body: unknown }) {
    const fetch_ = stubApi(spaces, listFailure);
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
      root.render(createElement(DataSpacesPage));
    });
    await act(async () => {});
    return { container, root, fetch: fetch_ };
  }

  it("lists the managed spaces of the namespace it opens on", async () => {
    const { container } = await render([space("实验数据", { name: "data-7c91f2", type: "vm" })]);
    const row = container.querySelector('[data-od-id="dataspace-row-data-7c91f2"]') as HTMLElement;
    expect(row).not.toBeNull();
    expect(row.textContent).toContain("实验数据");
    expect(row.textContent).toContain("虚拟机");
    expect(row.textContent).toContain("20Gi");
    expect(row.textContent).toContain("Bound");
    // The name is what the API is addressed by; the display name is only shown.
    expect(row.textContent).toContain("data-7c91f2");
  });

  it("says the namespace is empty instead of showing nothing", async () => {
    const { container } = await render([]);
    expect(container.querySelector('[data-od-id="dataspace-empty"]')!.textContent).toContain(zh["ds.empty"]);
  });

  it("names the reason when the listing cannot be read", async () => {
    // A failed read is a sentence, not a blank page: the code comes from the
    // route and the words come from the console's dictionaries.
    const { container } = await render([], { status: 500, body: { error: "spaceListFailed" } });
    expect(container.querySelector('[data-od-id="dataspace-error"]')!.textContent).toContain(zh["ds.err.spaceListFailed"]);
  });

  it("refuses a create the form should not submit", async () => {
    await render([]);
    // The dialog renders in a portal, so its controls are on document.
    await act(async () => {
      button(document, "dataspace-new").click();
    });
    await act(async () => {
      button(document, "dataspace-create-submit").click();
    });
    await act(async () => {});
    // An empty name never reaches the API: the same validation the route runs
    // refuses it first, so the user gets a sentence rather than an opaque 400.
    expect(document.querySelector('[data-od-id="dataspace-create-error"]')!.textContent).toContain(zh["ds.err.nameInvalid"]);
  });

  it("creates a space with the label and the type it was given, and adds it to the list", async () => {
    const { container, fetch: fetch_ } = await render([]);
    await act(async () => {
      button(document, "dataspace-new").click();
    });
    const name = document.querySelector('[data-od-id="dataspace-name"]') as HTMLInputElement;
    expect(name).not.toBeNull();
    setInput(name, "data-new");
    await act(async () => {
      button(document, "dataspace-create-submit").click();
    });
    await act(async () => {});

    const posted = (fetch_.mock.calls as unknown as Array<[string, RequestInit?]>).find(([, init]) => init?.method === "POST");
    expect(posted).toBeDefined();
    expect(JSON.parse(String(posted![1]?.body))).toMatchObject({
      namespace: "research-a",
      name: "data-new",
      capacity: "20Gi",
      type: "container",
    });
    // The created space comes back in the response and is added without a second
    // listing call.
    expect(container.querySelector('[data-od-id="dataspace-row-data-1"]')).not.toBeNull();
  });
});
