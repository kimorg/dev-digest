import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { NextIntlClientProvider, type AbstractIntlMessages } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { installFetch } from "@/test/fetch-router";
import context from "../../../messages/en/context.json";
import { ContextPreviewPanel } from "./ContextPreviewPanel";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("ContextPreviewPanel — links in a document (SPEC-008 AC-131)", () => {
  it("renders relative and mailto: links as text", async () => {
    installFetch(() => ({ body: { path: "docs/a.md", content: "[rel](../b.md) and [mail](mailto:a@b.co)" } }));
    render(
      <QueryClientProvider client={new QueryClient()}>
        <NextIntlClientProvider locale="en" messages={{ context } as unknown as AbstractIntlMessages}>
          <ContextPreviewPanel repoId="r1" path="docs/a.md" onClose={() => {}} />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );
    expect(await screen.findByText("rel")).toBeInTheDocument();
    expect(screen.getByText("mail")).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});
