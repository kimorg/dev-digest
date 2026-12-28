/* usePrLatestMultiRun + useRunReview — the PR page's "latest run" link data
   (SPEC-008 AC-135…AC-137, EC-27). */
import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { renderHook, cleanup, act } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { installFetch, calledRequests, type FakeResponse } from "@/test/fetch-router";
import { testQueryClient } from "@/test/multi-agent";
import { notify } from "@/lib/toast";
import { usePrLatestMultiRun } from "./multi-agent";
import { useRunReview } from "./reviews";

const LIST = "GET /pulls/pr1/multi-agent-runs?limit=1";
const summary = (id: string, status: string) => ({ id, ran_at: "2026-12-22T10:00:00Z", status, agent_count: 2 });
const boom: FakeResponse = { status: 500, body: { error: { code: "boom", message: "db down" } } };

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup(list: () => FakeResponse) {
  const spy = installFetch((url, init) => {
    const key = `${init?.method ?? "GET"} ${url}`;
    if (key === LIST) return list();
    if (key === "POST /pulls/pr1/review") {
      return { body: { pr_id: "pr1", multi_run_id: "m2", runs: [], reviews: [] } };
    }
    return undefined;
  });
  const client = testQueryClient();
  const view = renderHook(() => ({ latest: usePrLatestMultiRun("pr1"), run: useRunReview() }), {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  const loads = () => calledRequests(spy).filter((r) => r === LIST).length;
  return { ...view, client, loads };
}

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe("usePrLatestMultiRun — the running mark (AC-135)", () => {
  it("re-reads every 3 s while the newest run is running and stops once it is terminal", async () => {
    let status = "running";
    const { result, loads } = setup(() => ({ body: [summary("m1", status)] }));
    await advance(0);
    expect(result.current.latest?.status).toBe("running");

    await advance(2900);
    expect(loads()).toBe(1);
    status = "done";
    await advance(1000); // 3.9 s after the run finished at the latest
    expect(result.current.latest?.status).toBe("done");

    const settled = loads();
    await advance(10_000);
    expect(loads()).toBe(settled);
  });

  it("is null when the PR has no multi-run", async () => {
    const { result } = setup(() => ({ body: [] }));
    await advance(0);
    expect(result.current.latest).toBeNull();
  });
});

describe("usePrLatestMultiRun — after a start (AC-136)", () => {
  it("points to the new multi-run without a reload", async () => {
    let id = "m1";
    const { result } = setup(() => ({ body: [summary(id, "done")] }));
    await advance(0);
    expect(result.current.latest?.id).toBe("m1");

    id = "m2";
    await act(async () => {
      await result.current.run.mutateAsync({ prId: "pr1", agentIds: ["a1", "a2"] });
    });
    await advance(0);
    expect(result.current.latest?.id).toBe("m2");
  });
});

describe("usePrLatestMultiRun — a failed read (AC-137)", () => {
  it("gives null on a failed first load, without an error toast", async () => {
    const toast = vi.spyOn(notify, "error");
    const { result, loads } = setup(() => boom);
    await advance(5000);

    expect(loads()).toBeGreaterThan(0);
    expect(result.current.latest).toBeNull();
    expect(toast).not.toHaveBeenCalled();
  });

  it("keeps the last loaded run when a later refetch fails", async () => {
    let response: FakeResponse = { body: [summary("m1", "running")] };
    const toast = vi.spyOn(notify, "error");
    const { result, loads } = setup(() => response);
    await advance(0);

    response = boom;
    await advance(3100);
    expect(loads()).toBeGreaterThan(1);
    expect(result.current.latest?.id).toBe("m1");
    expect(toast).not.toHaveBeenCalled();
  });
});
