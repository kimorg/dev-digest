import { describe, it, expect, afterEach } from "vitest";
import { screen, cleanup } from "@testing-library/react";
import type { PrReviewComment } from "@/lib/types";
import { renderWithProviders } from "@/test/multi-agent";
import { CommentCard } from "./CommentCard";

afterEach(cleanup);

const COMMENT = {
  id: 1,
  user: "ana",
  body: "Write to [me](mailto:a@b.co) or read [the docs](https://example.com).",
  created_at: "2026-12-20T10:00:00Z",
  html_url: "https://github.com/o/r/pull/1#discussion_r1",
} as unknown as PrReviewComment;

describe("CommentCard — links in a comment body (SPEC-008 AC-131)", () => {
  it("renders a mailto: link as text and keeps the https one", () => {
    renderWithProviders(<CommentCard c={COMMENT} />);
    expect(screen.getByText("me")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "me" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "the docs" })).toHaveAttribute("href", "https://example.com");
  });
});
