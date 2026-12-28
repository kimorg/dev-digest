import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider, type AbstractIntlMessages } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { installFetch } from "@/test/fetch-router";
import skills from "../../../../../../../messages/en/skills.json";
import { ImportSkillForm } from "./ImportSkillForm";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("ImportSkillForm — links in the imported body preview (SPEC-008 AC-131)", () => {
  it("renders relative and mailto: links as text", async () => {
    installFetch(() => ({
      body: {
        name: "demo",
        description: "d",
        type: "custom",
        body: "[rel](./a.md) and [mail](mailto:a@b.co)",
        warnings: [],
        ignored_files: [],
      },
    }));
    render(
      <QueryClientProvider client={new QueryClient()}>
        <NextIntlClientProvider locale="en" messages={{ skills } as unknown as AbstractIntlMessages}>
          <ImportSkillForm onCreated={() => {}} />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );
    const file = new File(["# x"], "demo.md", { type: "text/markdown" });
    fireEvent.change(screen.getByTestId("skill-import-input"), { target: { files: [file] } });

    const preview = await screen.findByTestId("skill-import-preview");
    expect(preview).toHaveTextContent("rel and mail");
    expect(preview.querySelector("a")).toBeNull();
  });
});
