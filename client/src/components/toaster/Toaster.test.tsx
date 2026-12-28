import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import common from "../../../messages/en/common.json";
import { Toaster } from "./Toaster";

afterEach(cleanup);

describe("Toaster (smoke)", () => {
  it("lists toasts in a live region and reports dismissals", () => {
    const onDismiss = vi.fn();
    render(
      <NextIntlClientProvider locale="en" messages={{ common }}>
        <Toaster items={[{ id: 7, kind: "error", message: "Boom" }]} onDismiss={onDismiss} />
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Boom");
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(onDismiss).toHaveBeenCalledWith(7);
  });

  it("renders a toast's action as a link with its label and href (SPEC-008 AC-45)", () => {
    render(
      <NextIntlClientProvider locale="en" messages={{ common }}>
        <Toaster
          items={[
            { id: 1, kind: "success", message: "Started", action: { label: "Open results", href: "/x/runs/m1" } },
            { id: 2, kind: "info", message: "Plain" },
          ]}
          onDismiss={() => {}}
        />
      </NextIntlClientProvider>,
    );
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Open results" })).toHaveAttribute("href", "/x/runs/m1");
  });
});
