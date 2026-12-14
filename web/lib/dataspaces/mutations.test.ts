import { afterEach, describe, expect, it, vi } from "vitest";

import { BASE_PATH } from "@/lib/base-path";

import { planDirectoryUpload, spaceWrites } from "./mutations";

const NAMESPACE = "research-a";
const NAME = "data-7c91f2";
const BASE = `${BASE_PATH}/api/data-spaces/${NAMESPACE}/${NAME}`;

/** A file as a directory pick hands it over: the path it has inside the picked
 * directory, which is what the space-relative path is built from. */
function picked(relativePath: string): File {
  const file = new File(["contents"], relativePath.split("/").pop() as string);
  Object.defineProperty(file, "webkitRelativePath", { value: relativePath });
  return file;
}

interface Call {
  url: string;
  init: RequestInit | undefined;
}

/** What the routes answer, per call: a status, a cancel, or a connection that
 * never arrived. */
type Answer = number | "abort" | "network";

function stubFetch(answers: Answer[], before?: (index: number) => void) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const index = calls.length;
      calls.push({ url, init });
      before?.(index);
      const answer = answers[index] ?? 201;
      if (answer === "abort") throw Object.assign(new Error("The operation was aborted."), { name: "AbortError" });
      if (answer === "network") throw new TypeError("Failed to fetch");
      return {
        ok: answer >= 200 && answer < 300,
        status: answer,
        json: async () => (answer < 300 ? { path: "x", size: 8 } : { code: "FILE_ALREADY_EXISTS", message: "taken" }),
      };
    }),
  );
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("planning a directory upload", () => {
  it("plans the directories a picked tree needs, parents before children", () => {
    const files = [picked("test-a/sub/a.txt"), picked("test-a/b.txt")];
    const plan = planDirectoryUpload(files);

    // One level per call, so a child's parent has to be made first.
    expect(plan.directories).toEqual(["test-a", "test-a/sub"]);
    expect(plan.items.map((item) => item.path)).toEqual(["test-a/sub/a.txt", "test-a/b.txt"]);
    expect(plan.items[0].file).toBe(files[0]);
  });

  it("plans no directories for a plain file pick", () => {
    const plan = planDirectoryUpload([new File(["x"], "notes.txt")]);

    expect(plan.directories).toEqual([]);
    expect(plan.items.map((item) => item.path)).toEqual(["notes.txt"]);
  });

  it("names a directory once however many files sit under it", () => {
    const plan = planDirectoryUpload([picked("d/a.txt"), picked("d/b.txt"), picked("d/e/c.txt")]);

    expect(plan.directories).toEqual(["d", "d/e"]);
    expect(plan.items).toHaveLength(3);
  });
});

describe("running an upload", () => {
  const items = (relativePaths: string[]) => planDirectoryUpload(relativePaths.map(picked)).items;

  it("sends one file at a time, reporting progress as each one starts", async () => {
    const calls = stubFetch([201, 201]);
    const queue = items(["test-a/a.txt", "test-a/b.txt"]);
    const seen: Array<[number, number, string]> = [];

    const outcomes = await spaceWrites(NAMESPACE, NAME).upload(
      queue,
      (done, total, current) => seen.push([done, total, current]),
      new AbortController().signal,
    );

    expect(seen).toEqual([
      [0, 2, "test-a/a.txt"],
      [1, 2, "test-a/b.txt"],
    ]);
    expect(calls).toHaveLength(2);
    expect(calls[0].url).toBe(`${BASE}/uploads?path=test-a%2Fa.txt`);
    expect(calls[0].init?.method).toBe("POST");
    // The browser's own File, untouched: both hops stream it.
    expect(calls[0].init?.body).toBe(queue[0].file);
    expect(outcomes.map((outcome) => outcome.ok)).toEqual([true, true]);
  });

  it("keeps going after a file the service refuses", async () => {
    const calls = stubFetch([201, 409, 201]);

    const outcomes = await spaceWrites(NAMESPACE, NAME).upload(items(["a.txt", "b.txt", "c.txt"]), () => {}, new AbortController().signal);

    expect(calls).toHaveLength(3);
    expect(outcomes.map((outcome) => outcome.ok)).toEqual([true, false, true]);
    expect(outcomes[1].status).toBe(409);
    expect(outcomes[1].body).toEqual({ code: "FILE_ALREADY_EXISTS", message: "taken" });
  });

  it("treats a request that never arrived as that file's failure, not the queue's", async () => {
    const calls = stubFetch([201, "network", 201]);

    const outcomes = await spaceWrites(NAMESPACE, NAME).upload(items(["a.txt", "b.txt", "c.txt"]), () => {}, new AbortController().signal);

    expect(calls).toHaveLength(3);
    expect(outcomes.map((outcome) => outcome.status)).toEqual([201, 0, 201]);
    expect(outcomes[1].path).toBe("b.txt");
  });

  it("stops at a cancel, leaving the file it cut off unsent rather than failed", async () => {
    const controller = new AbortController();
    const calls = stubFetch([201, "abort", 201], (index) => {
      if (index === 1) controller.abort();
    });

    const outcomes = await spaceWrites(NAMESPACE, NAME).upload(
      items(["a.txt", "b.txt", "c.txt"]),
      () => {},
      controller.signal,
    );

    // The third file is never asked for, and the second is not blamed: nothing
    // was committed for it, so it is unsent, which is the caller's third count.
    expect(calls).toHaveLength(2);
    expect(outcomes.map((outcome) => outcome.path)).toEqual(["a.txt"]);
  });

  it("sends nothing at all when the cancel came first", async () => {
    const calls = stubFetch([201]);
    const controller = new AbortController();
    controller.abort();

    const outcomes = await spaceWrites(NAMESPACE, NAME).upload(items(["a.txt"]), () => {}, controller.signal);

    expect(calls).toHaveLength(0);
    expect(outcomes).toEqual([]);
  });
});

describe("making the directories first", () => {
  it("makes them shallowest first, however the caller ordered them", async () => {
    const calls = stubFetch([204, 204]);

    const result = await spaceWrites(NAMESPACE, NAME).makeDirectories(["test-a/sub", "test-a"]);

    expect(calls.map((call) => call.url)).toEqual([`${BASE}/directories`, `${BASE}/directories`]);
    expect(calls.map((call) => JSON.parse(String(call.init?.body)).path)).toEqual(["test-a", "test-a/sub"]);
    expect(calls[0].init?.headers).toEqual({ "content-type": "application/json" });
    expect(result).toEqual({ created: 2, failed: [] });
  });

  it("asks once for a directory many files named", async () => {
    const calls = stubFetch([204, 204]);

    await spaceWrites(NAMESPACE, NAME).makeDirectories(["d", "d/e", "d"]);

    expect(calls).toHaveLength(2);
    expect(calls.map((call) => JSON.parse(String(call.init?.body)).path)).toEqual(["d", "d/e"]);
  });

  it("reports the directories it could not make and still asks for the rest", async () => {
    const calls = stubFetch([409, 204]);

    const result = await spaceWrites(NAMESPACE, NAME).makeDirectories(["a", "b"]);

    expect(calls).toHaveLength(2);
    expect(result).toEqual({ created: 1, failed: ["a"] });
  });

  it("counts a directory it never managed to ask about as not made", async () => {
    const calls = stubFetch(["network"]);

    const result = await spaceWrites(NAMESPACE, NAME).makeDirectories(["a"]);

    expect(calls).toHaveLength(1);
    expect(result).toEqual({ created: 0, failed: ["a"] });
  });
});

describe("one directory at a time", () => {
  it("posts the path of the directory to make", async () => {
    const calls = stubFetch([204]);

    const result = await spaceWrites(NAMESPACE, NAME).createDirectory("notes");

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(`${BASE}/directories`);
    expect(calls[0].init?.method).toBe("POST");
    expect(calls[0].init?.headers).toEqual({ "content-type": "application/json" });
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ path: "notes" });
    expect(result.ok).toBe(true);
    expect(result.status).toBe(204);
  });

  it("hands the service's refusal back untouched", async () => {
    stubFetch([409]);

    const result = await spaceWrites(NAMESPACE, NAME).createDirectory("notes");

    expect(result.ok).toBe(false);
    expect(result.status).toBe(409);
    expect(result.body).toEqual({ code: "FILE_ALREADY_EXISTS", message: "taken" });
  });

  it("reports a request that never arrived as a failure with nothing to read", async () => {
    stubFetch(["network"]);

    const result = await spaceWrites(NAMESPACE, NAME).createDirectory("notes");

    expect(result).toEqual({ ok: false, status: 0, body: null });
  });
});

describe("renaming one entry", () => {
  it("posts the path and the name it should have", async () => {
    const calls = stubFetch([204]);

    const result = await spaceWrites(NAMESPACE, NAME).rename("notes/hello.txt", "hello-v2.txt");

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(`${BASE}/rename`);
    expect(calls[0].init?.method).toBe("POST");
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ path: "notes/hello.txt", newName: "hello-v2.txt" });
    expect(result.ok).toBe(true);
  });

  it("hands back the refusal of a name that is already taken", async () => {
    stubFetch([409]);

    const result = await spaceWrites(NAMESPACE, NAME).rename("a.txt", "b.txt");

    expect(result.status).toBe(409);
    expect(result.body).toEqual({ code: "FILE_ALREADY_EXISTS", message: "taken" });
  });
});

describe("deleting one entry", () => {
  it("names the entry and asks for the whole subtree when told to", async () => {
    const calls = stubFetch([204]);

    const result = await spaceWrites(NAMESPACE, NAME).remove("notes/old", true);

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(`${BASE}/entry?path=notes%2Fold&recursive=true`);
    expect(calls[0].init?.method).toBe("DELETE");
    expect(calls[0].init?.body).toBeUndefined();
    expect(result.ok).toBe(true);
    expect(result.status).toBe(204);
  });

  it("says so when it is not a recursive delete", async () => {
    const calls = stubFetch([204]);

    await spaceWrites(NAMESPACE, NAME).remove("a.txt", false);

    expect(calls[0].url).toBe(`${BASE}/entry?path=a.txt&recursive=false`);
  });

  it("hands back a refusal, partial or not, untouched", async () => {
    // Partial is the service saying it removed something before failing, which
    // is the caller's cue to re-read rather than trust what it has (design §8.2).
    stubFetch([409]);

    const result = await spaceWrites(NAMESPACE, NAME).remove("notes", true);

    expect(result.status).toBe(409);
    expect(result.body).toEqual({ code: "FILE_ALREADY_EXISTS", message: "taken" });
  });
});
