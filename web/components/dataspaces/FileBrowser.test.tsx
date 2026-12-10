import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BASE_PATH } from "@/lib/base-path";
import { dictionaries } from "@/lib/i18n/dictionaries";

import { FileBrowser } from "./FileBrowser";

const zh = dictionaries["zh-CN"];
const PATHNAME = "/data-spaces/research-a/data-7c91f2";

/** The search string the component reads, per case. */
const nav = vi.hoisted(() => ({ search: "" }));

vi.mock("next/navigation", () => ({
  usePathname: () => PATHNAME,
  useSearchParams: () => new URLSearchParams(nav.search),
}));

/** What one endpoint answers: a status and the body it carries either way. */
interface Answer {
  status: number;
  body: unknown;
}

function respond(answer: Answer) {
  const body = answer.body;
  return {
    ok: answer.status >= 200 && answer.status < 300,
    status: answer.status,
    json: async () => body,
    // A preview answers text/plain, so the component reads it as text.
    text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
  };
}

function entry(name: string, extra: Record<string, unknown> = {}) {
  return { name, isDir: false, size: 14, modTime: "2026-12-09T06:00:00Z", ...extra };
}

const SPACE = {
  name: "data-7c91f2",
  namespace: "research-a",
  uid: "uid-1",
  displayName: "实验数据",
  type: "vm",
  requestedStorage: "20Gi",
  phase: "Bound",
  createdAt: "2026-12-01T06:00:00Z",
};

const COMPLETE: Answer = { status: 200, body: { path: ".", status: "complete", entries: [entry("hello.txt")] } };

/** The two services as the component sees them: the space's summary, its
 * listing, and whatever the preview answers. */
function stubApi(listing: Answer, preview: Answer = { status: 200, body: "hello" }) {
  const fetch_ = vi.fn(async (url: string) => {
    if (url.includes("/preview")) return respond(preview);
    if (url.includes("/files")) return respond(listing);
    return respond({ status: 200, body: { space: SPACE } });
  });
  vi.stubGlobal("fetch", fetch_);
  return fetch_;
}

describe("data space browser", () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("cubestack-locale", "zh-CN");
    document.documentElement.dataset.locale = "zh-CN";
    nav.search = "";
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
  });

  async function render(listing: Answer, preview?: Answer) {
    const fetch_ = stubApi(listing, preview);
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
      root.render(createElement(FileBrowser, { namespace: "research-a", name: "data-7c91f2" }));
    });
    await act(async () => {});
    return { container, root, fetch: fetch_ };
  }

  it("lists the entries, linking a directory and stating a file's size", async () => {
    const { container } = await render({
      status: 200,
      body: {
        path: ".",
        status: "complete",
        entries: [entry("test-a", { isDir: true, size: 0 }), entry("hello.txt"), entry("train.log", { size: 2 * 1024 * 1024 })],
      },
    });

    // A directory is an href, so it opens in a new tab and survives a reload.
    const dir = container.querySelector('[data-od-id="file-enter-test-a"]')!.closest("a") as HTMLAnchorElement;
    expect(dir.getAttribute("href")).toBe(`${PATHNAME}?path=test-a`);
    expect(container.querySelector('[data-od-id="file-row-test-a"]')!.textContent).toContain("—");
    expect(container.querySelector('[data-od-id="file-row-hello.txt"]')!.textContent).toContain("14 B");
    expect(container.querySelector('[data-od-id="file-row-train.log"]')!.textContent).toContain("2 MiB");
  });

  it("offers the whole directory as a download, and every file with its own", async () => {
    const { container } = await render(COMPLETE);
    const href = (odId: string) => (container.querySelector(`[data-od-id="${odId}"]`) as HTMLAnchorElement).getAttribute("href");

    expect(href("dataspace-download-dir")).toBe(`${BASE_PATH}/api/data-spaces/research-a/data-7c91f2/download?path=.`);
    expect(href("file-download-hello.txt")).toBe(`${BASE_PATH}/api/data-spaces/research-a/data-7c91f2/download?path=hello.txt`);
  });

  it("pages without ever failing for a large directory", async () => {
    const firstPage: Answer = {
      status: 200,
      body: { path: ".", status: "more", nextCursor: "Yg", entries: [entry("a.txt"), entry("b.txt")] },
    };
    const { container, fetch: fetch_ } = await render(firstPage);

    const more = container.querySelector('[data-od-id="dataspace-load-more"]') as HTMLElement;
    expect(more).not.toBeNull();

    // The cursor is handed back verbatim; the second page is the directory's end.
    fetch_.mockImplementation(async (url: string) =>
      respond(
        url.includes("after=Yg")
          ? { status: 200, body: { path: ".", status: "complete", entries: [entry("c.txt")] } }
          : firstPage,
      ),
    );

    await act(async () => {
      more.click();
    });
    await act(async () => {});

    // Pages are appended rather than replaced: a name cursor never repeats one.
    const names = Array.from(container.querySelectorAll("[data-od-id^='file-row-']")).map((el) => el.getAttribute("data-od-id"));
    expect(names).toEqual(["file-row-a.txt", "file-row-b.txt", "file-row-c.txt"]);
    expect(container.querySelector('[data-od-id="dataspace-load-more"]')).toBeNull();
  });

  it("says a listing is incomplete when the scan window ran out", async () => {
    // windowExhausted is terminal: it is a status, not a page to ask after.
    const { container } = await render({
      status: 200,
      body: { path: ".", status: "windowExhausted", entries: [entry("a.txt")] },
    });
    expect(container.querySelector('[data-od-id="dataspace-window-exhausted"]')!.textContent).toContain(zh["ds.browse.windowExhausted"]);
    expect(container.querySelector('[data-od-id="dataspace-load-more"]')).toBeNull();
  });

  it("renders the file service's own refusal in the reader's language", async () => {
    // The service answers {code}; the console owns the sentence for it.
    const { container } = await render({ status: 409, body: { code: "DATA_SPACE_DELETING", message: "deleting" } });
    expect(container.querySelector('[data-od-id="dataspace-browse-error"]')!.textContent).toContain(zh["ds.fs.DATA_SPACE_DELETING"]);
  });

  it("renders the portal's own refusal for a space it cannot serve", async () => {
    // A different vocabulary on the wire: this one is the BFF's.
    const { container } = await render({ status: 503, body: { error: "fileServiceUnavailable" } });
    expect(container.querySelector('[data-od-id="dataspace-browse-error"]')!.textContent).toContain(zh["ds.err.fileServiceUnavailable"]);
  });

  it("opens a file's preview, and offers its download in the drawer", async () => {
    const { container } = await render(COMPLETE, { status: 200, body: "hello world" });

    await act(async () => {
      (container.querySelector('[data-od-id="file-preview-hello.txt"]') as HTMLElement).click();
    });
    await act(async () => {});

    // The drawer is a portal, so its contents are on document.
    expect(document.querySelector('[data-od-id="dataspace-preview-body"]')!.textContent).toBe("hello world");
    expect((document.querySelector('[data-od-id="dataspace-preview-download"]') as HTMLAnchorElement).getAttribute("href")).toBe(
      `${BASE_PATH}/api/data-spaces/research-a/data-7c91f2/download?path=hello.txt`,
    );
  });

  it("says why a file cannot be previewed instead of showing it empty", async () => {
    const { container } = await render(
      { status: 200, body: { path: ".", status: "complete", entries: [entry("bin.dat")] } },
      { status: 415, body: { code: "PREVIEW_UNSUPPORTED_TYPE" } },
    );

    await act(async () => {
      (container.querySelector('[data-od-id="file-preview-bin.dat"]') as HTMLElement).click();
    });
    await act(async () => {});

    expect(document.querySelector('[data-od-id="dataspace-preview-error"]')!.textContent).toContain(zh["ds.fs.PREVIEW_UNSUPPORTED_TYPE"]);
    expect(document.querySelector('[data-od-id="dataspace-preview-body"]')).toBeNull();
  });

  it("walks into a directory from the URL, and back out through the breadcrumb", async () => {
    nav.search = "path=test-a";
    const { container } = await render({ status: 200, body: { path: "test-a", status: "complete", entries: [entry("notes.md")] } });

    // The breadcrumb names the root and the directory it is in; the last one is
    // the current place, so it is not a link.
    const crumbs = Array.from(container.querySelectorAll('[data-od-id="dataspace-breadcrumb"] a'));
    expect(crumbs.map((a) => a.getAttribute("href"))).toEqual([PATHNAME]);
    expect(container.querySelector('[data-od-id="dataspace-breadcrumb"]')!.textContent).toContain("test-a");
    expect(container.querySelector('[data-od-id="file-row-notes.md"]')).not.toBeNull();
  });
});
