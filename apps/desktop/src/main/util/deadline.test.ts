import { afterEach, describe, expect, it, vi } from "vitest";
import { DeadlineExceeded, FileSteps, withDeadline } from "./deadline";

afterEach(() => {
  vi.useRealTimers();
});

describe("FileSteps", () => {
  const LATE = { code: "ETIMEDOUT" };
  /** A step that ends when the test says so. */
  const hung = () => {
    let end: (r: string) => void = () => undefined;
    const done = new Promise<string>((resolve) => (end = resolve));
    return { step: () => done, end };
  };

  it("one folder's steps take turns; one that hangs fails, and the next ones there at once, until it ends", async () => {
    const files = new FileSteps(40);
    const order: string[] = [];
    const a = hung();
    const begun = Date.now();
    const next = () => files.take("/maps", () => Promise.resolve(order.push("next")));
    const first = files.take("/maps", a.step, (r) => Promise.resolve(order.push(`undone: ${r}`)));
    const waiting = next();
    await expect(first).rejects.toMatchObject(LATE);
    await expect(waiting).rejects.toMatchObject(LATE);
    await expect(next()).rejects.toMatchObject(LATE);
    expect(Date.now() - begun).toBeLessThan(1000);
    // another folder goes on meanwhile
    await expect(files.take("/other", () => Promise.resolve("ok"))).resolves.toBe("ok");
    expect(order).toEqual([]); // what gave up waiting is never begun
    a.end("late");
    await next();
    expect(order).toEqual(["undone: late", "next"]);
  });

  it("a step that fails leaves the folder to the next, in the order they came", async () => {
    const files = new FileSteps(1000);
    const order: number[] = [];
    const steps = [1, 2, 3].map((n) =>
      files.take("/maps", async () => {
        await new Promise((r) => setTimeout(r, 5));
        order.push(n);
        if (n === 1) throw new Error("no");
      }),
    );
    await expect(steps[0]).rejects.toThrow("no");
    await Promise.all(steps.slice(1));
    expect(order).toEqual([1, 2, 3]);
  });
});

describe("withDeadline", () => {
  it("aborts with DeadlineExceeded after the time, not before", () => {
    vi.useFakeTimers();
    const s = withDeadline(undefined, 1_000);
    vi.advanceTimersByTime(999);
    expect(s.aborted).toBe(false);
    vi.advanceTimersByTime(1);
    expect(s.aborted).toBe(true);
    expect(s.reason).toBeInstanceOf(DeadlineExceeded);
  });

  it("aborts at once with the caller's reason when the caller's signal ends, and then never times out", () => {
    vi.useFakeTimers();
    const caller = new AbortController();
    const s = withDeadline(caller.signal, 1_000);
    caller.abort("stop");
    expect(s.aborted).toBe(true);
    expect(s.reason).toBe("stop");
    vi.advanceTimersByTime(5_000);
    expect(s.reason).toBe("stop");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("an already ended signal gives an ended one", () => {
    const caller = new AbortController();
    caller.abort("gone");
    expect(withDeadline(caller.signal, 1_000).reason).toBe("gone");
  });
});
