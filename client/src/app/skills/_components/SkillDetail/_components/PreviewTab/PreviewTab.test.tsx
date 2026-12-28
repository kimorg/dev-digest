import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { NextIntlClientProvider, type AbstractIntlMessages } from "next-intl";
import skills from "../../../../../../../messages/en/skills.json";
import { PreviewTab } from "./PreviewTab";

afterEach(cleanup);

describe("PreviewTab — links in a skill body (SPEC-008 AC-131)", () => {
  it("renders a relative link as text", () => {
    render(
      <NextIntlClientProvider locale="en" messages={{ skills } as unknown as AbstractIntlMessages}>
        <PreviewTab body="Follow [the checklist](./checklist.md)." />
      </NextIntlClientProvider>,
    );
    expect(screen.getByText("the checklist")).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});
