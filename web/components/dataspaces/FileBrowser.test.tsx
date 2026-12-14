import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BASE_PATH } from "@/lib/base-path";
import type { MessageKey } from "@/lib/i18n";
import { dictionaries } from "@/lib/i18n/dictionaries";

import { FileBrowser } from "./FileBrowser";

const zh = dictionaries["zh-CN"];

/** A dictionary sentence with its placeholders filled, the way a component
 * renders it — so a case can assert the sentence without repeating it. */
function filled(key: MessageKey, params: Record<string, string | number>): string {
  return zh[key].replace(/\{(\w+)\}/g, (match, name: string) => (name in params ? String(params[name]) : match));
}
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
  /** What this case mounted, unmounted again in afterEach. */
  const roots: Root[] = [];

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("cubestack-locale", "zh-CN");
    document.documentElement.dataset.locale = "zh-CN";
    nav.search = "";
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterEach(() => {
    // Unmount before the DOM goes: a dialog or drawer still on screen holds a
    // portal of its own, and clearing the body first leaves React unable to
    // remove it — a failure that surfaces in whichever case runs next.
    act(() => {
      roots.splice(0).forEach((root) => root.unmount());
    });
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
  });

  async function render(listing: Answer, preview?: Answer) {
    const fetch_ = stubApi(listing, preview);
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    roots.push(root);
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

describe("data space browser: uploading", () => {
  /** What this case mounted, unmounted again in afterEach. */
  const roots: Root[] = [];

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("cubestack-locale", "zh-CN");
    document.documentElement.dataset.locale = "zh-CN";
    nav.search = "";
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterEach(() => {
    // Unmount before the DOM goes: a dialog or drawer still on screen holds a
    // portal of its own, and clearing the body first leaves React unable to
    // remove it — a failure that surfaces in whichever case runs next.
    act(() => {
      roots.splice(0).forEach((root) => root.unmount());
    });
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
  });

  const BASE = `${BASE_PATH}/api/data-spaces/research-a/data-7c91f2`;

  interface Call {
    url: string;
    method: string;
    body: unknown;
  }

  /** The whole page's fetch: the listing, plus the write routes with the answers
   * this case wants, every call recorded in the order it was made. An answer
   * not asked for gets the route's ordinary success. */
  function stubPage(
    answers: {
      uploads?: Answer[];
      directories?: Answer[];
      renames?: Answer[];
      entries?: Answer[];
      /** The directory as it is read back: the last answer repeats. */
      listings?: Answer[];
    } = {},
  ) {
    const calls: Call[] = [];
    const uploads = [...(answers.uploads ?? [])];
    const directories = [...(answers.directories ?? [])];
    const renames = [...(answers.renames ?? [])];
    const entries = [...(answers.entries ?? [])];
    const listings = [...(answers.listings ?? [COMPLETE])];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, method: init?.method ?? "GET", body: init?.body });
        if (url.includes("/directories")) return respond(directories.shift() ?? { status: 204, body: null });
        if (url.includes("/rename")) return respond(renames.shift() ?? { status: 204, body: null });
        if (url.includes("/uploads")) return respond(uploads.shift() ?? { status: 201, body: { path: "x", size: 8 } });
        if (url.includes("/entry")) return respond(entries.shift() ?? { status: 204, body: null });
        if (url.includes("/files")) return respond(listings.length > 1 ? listings.shift()! : listings[0]);
        return respond(COMPLETE);
      }),
    );
    return calls;
  }

  async function mount() {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    roots.push(root);
    act(() => {
      root.render(createElement(FileBrowser, { namespace: "research-a", name: "data-7c91f2" }));
    });
    await act(async () => {});
    return container;
  }

  /** What a picker hands its input, and the event that follows. */
  async function pick(container: HTMLElement, odId: string, files: File[]) {
    const input = container.querySelector(`[data-od-id="${odId}"]`) as HTMLInputElement;
    Object.defineProperty(input, "files", { value: files, configurable: true });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => {});
  }

  /** Typing into a field: the native setter, then the event React listens for —
   * writing `.value` alone would leave React's state on the old string. */
  async function type(input: HTMLInputElement, value: string) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    await act(async () => {
      setter?.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }

  /** A dialog's field or button, which the dialog portals onto the document. */
  const inDialog = (odId: string) => document.querySelector(`[data-od-id="${odId}"]`) as HTMLElement;

  /** Every problem line the delete dialog is showing, joined: a partial delete
   * says both that it failed and that the directory is already shorter. */
  const problems = () =>
    Array.from(document.querySelectorAll('[data-od-id="dataspace-delete-error"]'))
      .map((node) => node.textContent)
      .join(" ");

  /** The recursion box, which is the input inside the dialog's labelled one. */
  const recursiveBox = () => inDialog("dataspace-delete-recursive").querySelector("input") as HTMLInputElement;

  async function click(element: HTMLElement) {
    await act(async () => {
      element.click();
    });
    await act(async () => {});
  }

  const writes = (calls: Call[]) => calls.filter((call) => call.method !== "GET");
  const result = (container: HTMLElement) => container.querySelector('[data-od-id="dataspace-upload-result"]')!.textContent;

  it("uploads a picked file into the directory on screen, then re-reads it", async () => {
    const calls = stubPage({ uploads: [{ status: 201, body: { path: "hello.txt", size: 5 } }] });
    const container = await mount();

    await pick(container, "dataspace-upload-input", [new File(["hello"], "hello.txt")]);

    expect(writes(calls).map((call) => call.url)).toEqual([`${BASE}/uploads?path=hello.txt`]);
    // The browser's own File is the body: neither hop has to buffer it.
    expect(writes(calls)[0].body).toBeInstanceOf(File);
    // The directory is re-read rather than patched, and the panel counts the
    // batch it actually saw.
    expect(calls.filter((call) => call.url.includes("/files"))).toHaveLength(2);
    expect(result(container)).toContain(filled("ds.upload.counts", { ok: 1, failed: 0, pending: 0 }));
  });

  it("names the file the service refused, and keeps the ones that got through", async () => {
    stubPage({
      uploads: [
        { status: 201, body: { path: "a.txt", size: 1 } },
        { status: 409, body: { code: "FILE_ALREADY_EXISTS", message: "taken" } },
      ],
    });
    const container = await mount();

    await pick(container, "dataspace-upload-input", [new File(["a"], "a.txt"), new File(["b"], "b.txt")]);

    // The service's code, in the reader's own language, next to the file's path.
    const failures = container.querySelector('[data-od-id="dataspace-upload-failures"]')!;
    expect(failures.textContent).toContain("b.txt");
    expect(failures.textContent).toContain(zh["ds.fs.FILE_ALREADY_EXISTS"]);
    expect(failures.textContent).not.toContain("a.txt");
    expect(result(container)).toContain(filled("ds.upload.counts", { ok: 1, failed: 1, pending: 0 }));
  });

  it("makes a picked directory's parents before the files inside it", async () => {
    const calls = stubPage({
      uploads: [{ status: 201, body: { path: "test-a/sub/a.txt", size: 5 } }],
      directories: [{ status: 204, body: null }],
    });
    const container = await mount();
    const nested = new File(["a"], "a.txt");
    Object.defineProperty(nested, "webkitRelativePath", { value: "test-a/sub/a.txt" });

    await pick(container, "dataspace-upload-dir-input", [nested]);

    expect(writes(calls).map((call) => call.url)).toEqual([
      `${BASE}/directories`,
      `${BASE}/directories`,
      `${BASE}/uploads?path=test-a%2Fsub%2Fa.txt`,
    ]);
    expect(writes(calls).slice(0, 2).map((call) => JSON.parse(String(call.body)).path)).toEqual(["test-a", "test-a/sub"]);
  });

  it("lands a file in the directory the browser is showing, not at the root", async () => {
    nav.search = "path=test-a";
    const calls = stubPage();
    const container = await mount();

    await pick(container, "dataspace-upload-input", [new File(["a"], "a.txt")]);

    expect(writes(calls).map((call) => call.url)).toEqual([`${BASE}/uploads?path=test-a%2Fa.txt`]);
  });

  it("stops at a cancel, counting the files it never sent", async () => {
    const calls: Call[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, method: init?.method ?? "GET", body: init?.body });
        if (!url.includes("/uploads")) return respond(COMPLETE);
        // The first file's request hangs until the cancel cuts it off, which is
        // what a real one does when its signal aborts.
        return await new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
        });
      }),
    );
    const container = await mount();

    await pick(container, "dataspace-upload-input", [new File(["a"], "a.txt"), new File(["b"], "b.txt")]);
    await act(async () => {
      (container.querySelector('[data-od-id="dataspace-upload-cancel"]') as HTMLElement).click();
    });
    await act(async () => {});

    // The second file is never asked for, and nothing is blamed on either: a
    // file that was not sent has no failure sentence.
    expect(calls.filter((call) => call.url.includes("/uploads"))).toHaveLength(1);
    expect(result(container)).toContain(filled("ds.upload.counts", { ok: 0, failed: 0, pending: 2 }));
    expect(container.querySelector('[data-od-id="dataspace-upload-failures"]')).toBeNull();
  });

  it("makes a directory under the one on screen, and re-reads it", async () => {
    const calls = stubPage({ directories: [{ status: 204, body: null }] });
    const container = await mount();

    await click(container.querySelector('[data-od-id="dataspace-new-folder"]') as HTMLElement);
    await type(inDialog("dataspace-folder-name") as HTMLInputElement, "notes");
    await click(inDialog("dataspace-folder-submit"));

    expect(writes(calls).map((call) => call.url)).toEqual([`${BASE}/directories`]);
    expect(JSON.parse(String(writes(calls)[0].body))).toEqual({ path: "notes" });
    // The new directory is shown because the listing was re-read, not assumed.
    expect(calls.filter((call) => call.url.includes("/files"))).toHaveLength(2);
  });

  it("says why a directory could not be made, and stays open to be corrected", async () => {
    stubPage({ directories: [{ status: 409, body: { code: "NOT_A_DIRECTORY", message: "a file holds that name" } }] });
    const container = await mount();

    await click(container.querySelector('[data-od-id="dataspace-new-folder"]') as HTMLElement);
    await type(inDialog("dataspace-folder-name") as HTMLInputElement, "notes.txt");
    await click(inDialog("dataspace-folder-submit"));

    expect(inDialog("dataspace-folder-error").textContent).toContain(zh["ds.fs.NOT_A_DIRECTORY"]);
    expect(inDialog("dataspace-folder-name")).not.toBeNull();
  });

  it("renames an entry in its own directory, and re-reads the list", async () => {
    const calls = stubPage({ renames: [{ status: 204, body: null }] });
    const container = await mount();

    await click(container.querySelector('[data-od-id="file-rename-hello.txt"]') as HTMLElement);
    // The dialog opens on the name it has, so a small change is a small edit.
    expect((inDialog("dataspace-rename-name") as HTMLInputElement).value).toBe("hello.txt");
    await type(inDialog("dataspace-rename-name") as HTMLInputElement, "hello-v2.txt");
    await click(inDialog("dataspace-rename-submit"));

    expect(writes(calls).map((call) => call.url)).toEqual([`${BASE}/rename`]);
    expect(JSON.parse(String(writes(calls)[0].body))).toEqual({ path: "hello.txt", newName: "hello-v2.txt" });
    expect(calls.filter((call) => call.url.includes("/files"))).toHaveLength(2);
  });

  it("refuses a name with a slash in it before asking the service for anything", async () => {
    const calls = stubPage();
    const container = await mount();

    await click(container.querySelector('[data-od-id="file-rename-hello.txt"]') as HTMLElement);
    await type(inDialog("dataspace-rename-name") as HTMLInputElement, "sub/hello.txt");
    await click(inDialog("dataspace-rename-submit"));

    // A rename moves an entry within its own directory: a slash names another
    // one, which is not this button's job and is not sent to be refused.
    expect(inDialog("dataspace-rename-error").textContent).toContain(zh["ds.rename.invalid"]);
    expect(writes(calls)).toHaveLength(0);
  });

  it("does not leave one directory's count under the next directory", async () => {
    stubPage({ uploads: [{ status: 201, body: { path: "a.txt", size: 1 } }] });
    const container = await mount();

    await pick(container, "dataspace-upload-input", [new File(["a"], "a.txt")]);
    expect(container.querySelector('[data-od-id="dataspace-upload-result"]')).not.toBeNull();

    // Moving on leaves the report behind: the breadcrumb above it names the
    // directory, so a count from another one would be read as belonging here.
    nav.search = "path=test-a";
    await act(async () => {
      roots[0].render(createElement(FileBrowser, { namespace: "research-a", name: "data-7c91f2" }));
    });
    await act(async () => {});

    expect(container.querySelector('[data-od-id="dataspace-upload-result"]')).toBeNull();
  });

  /** A directory next to a file, for the cases a directory's own rules need. */
  const WITH_DIR: Answer = {
    status: 200,
    body: { path: ".", status: "complete", entries: [entry("test-a", { isDir: true, size: 0 }), entry("hello.txt")] },
  };
  const WITHOUT_DIR: Answer = { status: 200, body: { path: ".", status: "complete", entries: [entry("hello.txt")] } };

  it("deletes a file after one confirmation, and re-reads the directory", async () => {
    const calls = stubPage({ entries: [{ status: 204, body: null }] });
    const container = await mount();

    await click(container.querySelector('[data-od-id="file-delete-hello.txt"]') as HTMLElement);

    // A file has nothing inside it to recurse into, so it is not offered.
    expect(inDialog("dataspace-delete-recursive")).toBeNull();
    await click(inDialog("dataspace-delete-submit"));

    expect(writes(calls).map((call) => call.url)).toEqual([`${BASE}/entry?path=hello.txt&recursive=false`]);
    expect(writes(calls)[0].method).toBe("DELETE");
    expect(calls.filter((call) => call.url.includes("/files"))).toHaveLength(2);
  });

  it("deletes a directory and its contents only when the box is ticked", async () => {
    const calls = stubPage({ listings: [WITH_DIR, WITHOUT_DIR], entries: [{ status: 204, body: null }] });
    const container = await mount();

    await click(container.querySelector('[data-od-id="file-delete-test-a"]') as HTMLElement);
    await click(recursiveBox());
    await click(inDialog("dataspace-delete-submit"));

    expect(writes(calls).map((call) => call.url)).toEqual([`${BASE}/entry?path=test-a&recursive=true`]);
    // The row is gone because the directory was read again, not because it was
    // taken out of the one on screen.
    expect(container.querySelector('[data-od-id="file-row-test-a"]')).toBeNull();
  });

  it("shows the refusal of a directory that still has something in it", async () => {
    const calls = stubPage({
      listings: [WITH_DIR],
      entries: [{ status: 409, body: { code: "DIRECTORY_NOT_EMPTY", message: "not empty" } }],
    });
    const container = await mount();

    await click(container.querySelector('[data-od-id="file-delete-test-a"]') as HTMLElement);
    await click(inDialog("dataspace-delete-submit"));

    expect(writes(calls).map((call) => call.url)).toEqual([`${BASE}/entry?path=test-a&recursive=false`]);
    expect(problems()).toContain(zh["ds.fs.DIRECTORY_NOT_EMPTY"]);
    expect(container.querySelector('[data-od-id="file-row-test-a"]')).not.toBeNull();
  });

  it("says a recursive delete may only have taken part of the directory", async () => {
    const calls = stubPage({
      listings: [WITH_DIR, WITHOUT_DIR],
      entries: [{ status: 500, body: { code: "INTERNAL_ERROR", message: "the write failed", partial: true } }],
    });
    const container = await mount();

    await click(container.querySelector('[data-od-id="file-delete-test-a"]') as HTMLElement);
    await click(recursiveBox());
    await click(inDialog("dataspace-delete-submit"));

    // An answer that failed and a directory that is not what it was: the user is
    // told both, and the listing is re-read because of the second.
    expect(problems()).toContain(zh["ds.fs.INTERNAL_ERROR"]);
    expect(problems()).toContain(zh["ds.delete.partial"]);
    expect(calls.filter((call) => call.url.includes("/files"))).toHaveLength(2);
  });
});
