import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { EvalCaseListItem } from "@devdigest/shared";
import evalMessages from "../../../../../../../../../../messages/en/eval.json";
import common from "../../../../../../../../../../messages/en/common.json";
import { installFetch, calledRequests } from "@/test/fetch-router";
import { DIFF, makeCase, makeResult } from "@/test/eval-fixtures";
import { EvalCaseModal } from "./EvalCaseModal";

function renderModal(existing: EvalCaseListItem | null = null, onClose = vi.fn()) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ eval: evalMessages, common }}>
        <EvalCaseModal agentId="a1" existing={existing} onClose={onClose} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return onClose;
}

const expectedBox = () => screen.getByRole("textbox", { name: "Expected output" }) as HTMLTextAreaElement;
const set = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("EvalCaseModal — form (AC-34…AC-37, AC-39, AC-45, AC-46)", () => {
  it("shows the layout, validates name and JSON, and builds a skeleton from the first diff file", () => {
    installFetch(() => undefined);
    renderModal();
    expect(screen.getByText("New eval case")).toBeInTheDocument();
    expect(screen.getByText("POSITIVE CASE")).toBeInTheDocument();
    expect(screen.getByText("MUST find")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Name" })).toBeInTheDocument();
    expect(screen.getByText("valid JSON")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Actual output" })).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Run on save" })).toHaveAttribute("aria-checked", "false");

    // empty name keeps Save disabled (AC-39)
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    set(screen.getByRole("textbox", { name: "Name" }), "my-case");
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();

    // invalid JSON (AC-36)
    set(expectedBox(), "{not json");
    expect(screen.getByText("invalid JSON")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Run case" })).toBeDisabled();
    // valid JSON but not an array of expectations
    set(expectedBox(), '{"file":"a.ts"}');
    expect(screen.getByText("invalid JSON")).toBeInTheDocument();
    set(expectedBox(), "[]");

    // diff → Files tab (AC-45) and skeleton on its first file (AC-37)
    set(screen.getByRole("textbox", { name: "Diff" }), DIFF);
    fireEvent.click(screen.getByRole("button", { name: "Finding skeleton" }));
    const parsed = JSON.parse(expectedBox().value);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({ file: "src/config.ts", start_line: 1, end_line: 1 });
    expect(Object.keys(parsed[0])).toEqual(expect.arrayContaining(["file", "start_line", "end_line", "severity", "category", "title"]));

    fireEvent.click(screen.getByRole("button", { name: "Files" }));
    expect(screen.getByText("src/config.ts")).toBeInTheDocument();
    expect(screen.getByText("+2")).toBeInTheDocument();
    expect(screen.getByText("−1")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "PR meta" }));
    expect(screen.getByRole("textbox", { name: "Title" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Description" })).toBeInTheDocument();
  });

  it("switches to the amber negative banner when the case type is picked (AC-35)", () => {
    installFetch(() => undefined);
    renderModal();
    fireEvent.click(screen.getByRole("button", { name: /POSITIVE CASE/ }));
    expect(screen.getByText("NEGATIVE CASE")).toBeInTheDocument();
    expect(screen.getByText("MUST NOT flag")).toBeInTheDocument();
    expect(screen.queryByText("POSITIVE CASE")).not.toBeInTheDocument();
  });
});

describe("EvalCaseModal — save (AC-38, AC-50)", () => {
  function routes() {
    return installFetch((url, init) => {
      const method = init?.method ?? "GET";
      if (url === "/agents/a1/eval-cases" && method === "POST") return { status: 201, body: makeCase({ id: "new1" }) };
      if (url === "/eval-cases/new1/runs" && method === "POST") return { status: 202, body: { result_id: "r" } };
      return undefined;
    });
  }
  function fillAndSave() {
    set(screen.getByRole("textbox", { name: "Name" }), "my-case");
    set(screen.getByRole("textbox", { name: "Diff" }), DIFF);
    set(expectedBox(), JSON.stringify([{ file: "src/config.ts", start_line: 11, end_line: 11 }]));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
  }

  it("Run on save off: Save posts the case, closes, and starts no run", async () => {
    const spy = routes();
    const onClose = renderModal();
    fillAndSave();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const post = spy.mock.calls.find(([u, i]) => String(u).endsWith("/agents/a1/eval-cases") && (i as RequestInit).method === "POST");
    expect(JSON.parse((post![1] as RequestInit).body as string)).toMatchObject({
      name: "my-case",
      case_kind: "must_find",
      expected_output: [{ file: "src/config.ts", start_line: 11, end_line: 11 }],
    });
    expect(calledRequests(spy).some((r) => r.includes("/runs"))).toBe(false);
  });

  it("Run on save on: Save also starts a single-case run of the saved case", async () => {
    const spy = routes();
    const onClose = renderModal();
    fireEvent.click(screen.getByRole("switch", { name: "Run on save" }));
    fillAndSave();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    await waitFor(() => expect(calledRequests(spy)).toContain("POST /eval-cases/new1/runs"));
  });
});

describe("EvalCaseModal — finding-born edit (AC-47)", () => {
  it("shows the source line and keeps the diff and PR meta read-only; Save patches", async () => {
    const spy = installFetch((url, init) =>
      url === "/eval-cases/c9" && init?.method === "PATCH" ? { body: makeCase({ id: "c9" }) } : undefined,
    );
    const existing = makeCase({
      id: "c9",
      name: "from-finding",
      source: "finding",
      source_finding_id: "f1",
      input_meta: { title: "PR title", body: "body", pr_number: 42 },
    });
    const onClose = renderModal(existing);
    expect(screen.getByText("Edit eval case")).toBeInTheDocument();
    expect(screen.getByText("From finding: Key · PR #42")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Diff" })).toHaveAttribute("readonly");
    fireEvent.click(screen.getByRole("button", { name: "PR meta" }));
    expect(screen.getByRole("textbox", { name: "Title" })).toHaveAttribute("readonly");
    expect(screen.getByRole("textbox", { name: "Description" })).toHaveAttribute("readonly");

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(calledRequests(spy)).toContain("PATCH /eval-cases/c9");
  });
});

describe("EvalCaseModal — dry run (AC-48, AC-49, AC-51, untrusted)", () => {
  function prepare(res: { status?: number; body?: unknown }) {
    const spy = installFetch((url, init) =>
      url === "/agents/a1/eval-cases/dry-run" && init?.method === "POST" ? res : undefined,
    );
    renderModal(makeCase({ id: "c1" }));
    fireEvent.click(screen.getByRole("button", { name: "Run case" }));
    return spy;
  }

  it("a failed run shows the kept findings as text and a red banner with seconds and cost", async () => {
    const kept = [
      { id: "k1", severity: "WARNING" as const, category: "bug" as const, title: "<img src=x onerror=alert(1)>", file: "src/config.ts", start_line: 11, end_line: 11, rationale: "r", confidence: 0.9 },
    ];
    const spy = prepare({ body: makeResult({ status: "failed", kept, duration_ms: 1500, cost_usd: 0.002 }) });
    await screen.findByText("Last run failed");
    expect(screen.getByText("0/1 passed · 1.5 s · $0.0020")).toBeInTheDocument();
    const actual = screen.getByRole("textbox", { name: "Actual output" }) as HTMLTextAreaElement;
    expect(JSON.parse(actual.value)[0].title).toBe("<img src=x onerror=alert(1)>");
    expect(document.querySelector("img")).toBeNull();
    // the dry run sends the form content, nothing else is stored
    const body = JSON.parse((spy.mock.calls[0]![1] as RequestInit).body as string);
    expect(body).toMatchObject({ case_kind: "must_find", input_diff: DIFF });
    expect(calledRequests(spy).every((r) => r === "POST /agents/a1/eval-cases/dry-run")).toBe(true);
  });

  it("a passed run shows 'Last run passed' 1/1", async () => {
    prepare({ body: makeResult({ status: "passed", duration_ms: 2000, cost_usd: null }) });
    await screen.findByText("Last run passed");
    expect(screen.getByText("1/1 passed · 2.0 s · —")).toBeInTheDocument();
  });

  it("an errored run shows 'Last run errored' and the error text literally", async () => {
    prepare({ body: makeResult({ status: "errored", error: "<b>boom</b>", duration_ms: 100 }) });
    await screen.findByText("Last run errored");
    expect(screen.getByText("<b>boom</b>")).toBeInTheDocument();
  });

  it("a 504 shows 'Case timed out after 120 s'", async () => {
    prepare({ status: 504, body: { error: { code: "eval_case_timeout", message: "timed out" } } });
    expect(await screen.findByText("Case timed out after 120 s")).toBeInTheDocument();
  });
});
