import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClientProvider } from "@tanstack/react-query";
import messages from "../../../../../../../../../../messages/en/prReview.json";

const notifyError = vi.fn();
vi.mock("@/lib/toast", () => ({
  notify: { error: (m: string) => notifyError(m), success: vi.fn(), info: vi.fn(), toast: vi.fn() },
}));

import { createQueryClient } from "@/lib/query-client";
import { FindingCard } from "../../FindingCard";
import type { FindingRecord } from "@devdigest/shared";

const FINDING: FindingRecord = {
  id: "f1",
  severity: "CRITICAL",
  category: "security",
  title: "Hardcoded secret",
  file: "src/config.ts",
  start_line: 11,
  end_line: 11,
  rationale: "A secret is committed.",
  suggestion: null,
  confidence: 0.95,
  kind: "finding",
  trifecta_components: null,
  evidence: null,
  review_id: "r1",
  accepted_at: null,
  dismissed_at: null,
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

/** Routes fetch by URL: the case list for agent a1 and the create call. */
function stubFetch(opts: { cases?: unknown[]; create?: () => Response }) {
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/agents/a1/eval-cases")) return json(opts.cases ?? []);
    if (url.endsWith("/findings/f1/eval-case") && init?.method === "POST") {
      return opts.create ? opts.create() : json({ id: "c1", agent_id: "a1" }, 201);
    }
    return json({}, 404);
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}

function renderCard(f: FindingRecord, agentId: string | null = "a1") {
  return render(
    <QueryClientProvider client={createQueryClient()}>
      <NextIntlClientProvider locale="en" messages={{ prReview: messages }}>
        <FindingCard f={f} defaultExpanded onAction={() => {}} agentId={agentId} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  notifyError.mockClear();
});

describe("EvalCaseButton — in the finding card", () => {
  it("sits right after Dismiss (AC-1)", () => {
    stubFetch({});
    renderCard({ ...FINDING, accepted_at: "2026-10-01T10:00:00Z" });
    const buttons = screen.getAllByRole("button").map((b) => b.textContent?.trim());
    const i = buttons.indexOf("Dismiss");
    expect(i).toBeGreaterThan(-1);
    expect(buttons[i + 1]).toBe("Turn into eval case");
  });

  it("is disabled with the hint while the finding is undecided (AC-2)", () => {
    stubFetch({});
    renderCard(FINDING);
    const btn = screen.getByRole("button", { name: "Turn into eval case" });
    expect(btn).toBeDisabled();
    expect(btn).toHaveAccessibleDescription("Accept or dismiss the finding first");
  });

  it("shows 'In eval set ✓' linking to the agent's Evals tab once a case exists (AC-8)", async () => {
    stubFetch({ cases: [{ id: "c1", source_finding_id: "f1" }] });
    renderCard({ ...FINDING, dismissed_at: "2026-10-01T10:00:00Z" });
    const link = await screen.findByRole("link", { name: /In eval set/ });
    expect(link).toHaveAttribute("href", "/agents/a1?tab=evals");
    expect(screen.queryByRole("button", { name: "Turn into eval case" })).not.toBeInTheDocument();
  });

  it("toasts the API error and keeps the button enabled when creation fails (AC-14, EC-1)", async () => {
    const fetchFn = stubFetch({
      create: () => json({ error: { code: "finding_outside_diff", message: "Finding is outside the diff" } }, 422),
    });
    renderCard({ ...FINDING, accepted_at: "2026-10-01T10:00:00Z" });
    fireEvent.click(screen.getByRole("button", { name: "Turn into eval case" }));
    await waitFor(() => expect(notifyError).toHaveBeenCalledWith("Finding is outside the diff"));
    expect(fetchFn.mock.calls.some(([u]) => String(u).endsWith("/findings/f1/eval-case"))).toBe(true);
    await waitFor(() => expect(screen.getByRole("button", { name: "Turn into eval case" })).toBeEnabled());
  });
});
