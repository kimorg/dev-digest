import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { EvalCompareResult } from "@devdigest/shared";
import evalMessages from "../../../../../../messages/en/eval.json";
import { installFetch } from "@/test/fetch-router";
import { makeCompare } from "@/test/eval-fixtures";
import { CompareRunsModal } from "./CompareRunsModal";

/** Compare button + modal, like the page mounts them; the opener is focused explicitly (jsdom click does not move focus). */
function Harness() {
  const [open, setOpen] = React.useState(false);
  const btn = React.useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={btn} onClick={() => setOpen(true)}>
        Compare
      </button>
      {open && <CompareRunsModal baseId="rb" headId="rh" restoreFocusTo={btn} onClose={() => setOpen(false)} />}
    </>
  );
}

async function openModal(result: EvalCompareResult) {
  installFetch((url) => (url === "/eval-runs/compare?base=rb&head=rh" ? { body: result } : undefined));
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ eval: evalMessages }}>
        <Harness />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  const opener = screen.getByRole("button", { name: "Compare" });
  opener.focus();
  fireEvent.click(opener);
  await screen.findByText("Compare runs · v6 → v7");
  return opener;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("CompareRunsModal — content (AC-117, AC-119…AC-125)", () => {
  it("shows title, subtitle, 'old → new' tiles, strict / unexpected, lists and the prompt diff", async () => {
    await openModal(
      makeCompare({
        only_in_base: 1,
        only_in_head: 2,
        changed_cases: 1,
        common_cases: 5,
        skills_changes: { added: ["owasp"], removed: ["style"], body_changed: ["secrets"] },
        model_change: { from: { provider: "openai", model: "gpt-4.1" }, to: { provider: "anthropic", model: "claude-x" } },
      }),
    );
    expect(screen.getByText("Old prompt vs new — metric deltas and prompt diff on the 5-trace gold set")).toBeInTheDocument();
    expect(within(screen.getByTestId("eval-tile-recall")).getByText("80% → 85%")).toBeInTheDocument();
    expect(within(screen.getByTestId("eval-tile-recall")).getByText("↑ +5 pts")).toBeInTheDocument();
    expect(within(screen.getByTestId("eval-tile-precision")).getByText("90% → 88%")).toBeInTheDocument();
    expect(within(screen.getByTestId("eval-tile-precision")).getByText("↓ −2 pts")).toBeInTheDocument();
    expect(within(screen.getByTestId("eval-tile-citation")).getByText("95% → 95%")).toBeInTheDocument();
    expect(within(screen.getByTestId("eval-tile-cost")).getByText("$0.010 → $0.020")).toBeInTheDocument();

    expect(screen.getByText("Case sets differ: 1 only in v6, 2 only in v7, 1 changed — metrics compare the 5 common cases")).toBeInTheDocument();
    expect(screen.getByText("Strict precision: 70% → 60%")).toBeInTheDocument();
    expect(screen.getByText("Unexpected findings: 2 → 3")).toBeInTheDocument();
    expect(screen.getByText("no-secret-in-logs")).toBeInTheDocument();
    expect(screen.getByText("sql-injection")).toBeInTheDocument();
    expect(screen.getByText("Newly failing")).toBeInTheDocument();
    expect(screen.getByText("Newly passing")).toBeInTheDocument();

    expect(screen.getByText("added: owasp")).toBeInTheDocument();
    expect(screen.getByText("removed: style")).toBeInTheDocument();
    expect(screen.getByText("body changed: secrets")).toBeInTheDocument();
    expect(screen.getByText("Model: openai/gpt-4.1 → anthropic/claude-x")).toBeInTheDocument();

    expect(screen.getByText("System prompt diff")).toBeInTheDocument();
    expect(screen.getByText("v6 (old)")).toBeInTheDocument();
    expect(screen.getByText("v7 (new)")).toBeInTheDocument();
    expect(screen.getByText("Be concise.")).toBeInTheDocument();
    expect(screen.getByText("Report every issue.")).toBeInTheDocument();
    expect(screen.queryByText("Same config — differences are model noise")).not.toBeInTheDocument();
    expect(screen.queryByText(/^Case sets differ/)).toBeInTheDocument();
  });

  it("states what is unchanged, and the same-config note", async () => {
    await openModal(
      makeCompare({
        same_config: true,
        newly_failing: [],
        newly_passing: [],
        prompt_diff: [{ kind: "same", text: "You are a reviewer." }],
      }),
    );
    expect(screen.getByText("Skills unchanged")).toBeInTheDocument();
    expect(screen.getByText("Model unchanged")).toBeInTheDocument();
    expect(screen.getByText("System prompt unchanged")).toBeInTheDocument();
    expect(screen.getByText("Same config — differences are model noise")).toBeInTheDocument();
    expect(screen.queryByText(/^Case sets differ/)).not.toBeInTheDocument();
  });

  it("renders prompt text and case names as text, never as markup (untrusted)", async () => {
    await openModal(
      makeCompare({
        newly_failing: ["<b>bold-case</b>"],
        prompt_diff: [{ kind: "added", text: '<img src=x onerror="alert(1)">' }],
      }),
    );
    expect(screen.getByText('<img src=x onerror="alert(1)">')).toBeInTheDocument();
    expect(screen.getByText("<b>bold-case</b>")).toBeInTheDocument();
    expect(document.querySelector("img")).toBeNull();
    expect(document.querySelector("b")).toBeNull();
  });
});

describe("CompareRunsModal — keyboard (AC-127, NFR-6)", () => {
  it("Escape closes the modal and returns focus to the Compare button", async () => {
    const opener = await openModal(makeCompare());
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(opener).toHaveFocus();
  });

  it("Close and × both close and restore focus", async () => {
    const opener = await openModal(makeCompare());
    const dialog = screen.getByRole("dialog");
    const close = within(dialog).getAllByRole("button", { name: /close|×/i });
    expect(close.length).toBeGreaterThanOrEqual(2);
    fireEvent.click(within(dialog).getAllByRole("button", { name: "Close" }).at(-1)!);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(opener).toHaveFocus();
  });

  it("Tab and Shift+Tab wrap inside the modal", async () => {
    await openModal(makeCompare());
    const dialog = screen.getByRole("dialog");
    const buttons = within(dialog).getAllByRole("button");
    const first = buttons[0]!;
    const last = buttons[buttons.length - 1]!;

    last.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(first).toHaveFocus();

    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(last).toHaveFocus();

    // focus that escaped is pulled back in
    (screen.getByRole("button", { name: "Compare" }) as HTMLElement).focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(dialog.contains(document.activeElement)).toBe(true);
  });
});
