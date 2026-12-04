import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEvalRun } from "./eval";
import { installFetch, calledRequests } from "@/test/fetch-router";
import { makeRun } from "@/test/eval-fixtures";

beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("useEvalRun — polling (AC-76)", () => {
  it("re-reads the run every 2 s while in progress and stops after completed", async () => {
    let status: "running" | "completed" = "running";
    const spy = installFetch((url) =>
      url === "/eval-runs/run1" ? { body: { ...makeRun({ id: "run1", status }), case_results: [] } } : undefined,
    );
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    const gets = () => calledRequests(spy).filter((r) => r === "GET /eval-runs/run1").length;

    const { result } = renderHook(() => useEvalRun("run1"), { wrapper });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(result.current.data?.status).toBe("running");
    expect(gets()).toBe(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(gets()).toBe(2);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(gets()).toBe(3);

    status = "completed";
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(gets()).toBe(4);
    expect(result.current.data?.status).toBe("completed");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(gets()).toBe(4);
  });
});
