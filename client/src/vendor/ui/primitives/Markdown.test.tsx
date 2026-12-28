import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { Markdown } from "./Markdown";

afterEach(cleanup);

describe("Markdown — safe rendering (AC-54, AC-55)", () => {
  it("shows raw HTML as text, not as markup", () => {
    const { container } = render(<Markdown>{"before <b>x</b> <script>alert(1)</script>"}</Markdown>);
    expect(container.querySelector("b")).toBeNull();
    expect(container.querySelector("script")).toBeNull();
    expect(container).toHaveTextContent("<b>x</b>");
  });

  it("keeps http and https links clickable (SPEC-008 AC-118)", () => {
    render(<Markdown>{"[a](https://example.com) [b](http://example.com)"}</Markdown>);
    expect(screen.getAllByRole("link").map((l) => l.getAttribute("href"))).toEqual([
      "https://example.com",
      "http://example.com",
    ]);
  });

  it("renders mailto, relative and anchor links as plain text (SPEC-008 AC-118, AC-131)", () => {
    const { container } = render(
      <Markdown>
        {"[c](mailto:a@b.co) [d](./docs/x.md) [e](#anchor) [f](/root) [g](//evil.example) bare@example.com"}
      </Markdown>,
    );
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(container.querySelector("a")).toBeNull();
    expect(container).toHaveTextContent("c d e f g bare@example.com");
  });

  // User decision extending AC-118 / AC-131: "link instead of image, everywhere".
  it("renders an http(s) image as a link to its source, with the attributes of any link, never an <img>", () => {
    const { container } = render(
      <Markdown>
        {"[plain](https://example.com/a) ![chart](https://example.com/p.png) ![](http://example.com/q.png)"}
      </Markdown>,
    );
    expect(container.querySelector("img")).toBeNull();
    const [plain, named, unnamed] = screen.getAllByRole("link");
    expect(named).toHaveAccessibleName("chart");
    expect(named).toHaveAttribute("href", "https://example.com/p.png");
    expect(unnamed).toHaveAccessibleName("http://example.com/q.png");
    expect(unnamed).toHaveAttribute("href", "http://example.com/q.png");
    const attributes = (a: Element) =>
      [...a.attributes].filter((x) => x.name !== "href").map((x) => `${x.name}=${x.value}`);
    expect(attributes(named!)).toEqual(attributes(plain!));
  });

  it("renders an image with any other source as plain text", () => {
    const { container } = render(
      <Markdown>
        {"![rel](./p.png) ![proto](//evil.example/p.png) ![data](data:image/png;base64,AAAA) ![js](javascript:alert(1)) ![mail](mailto:a@b.co) ![](/root.png)"}
      </Markdown>,
    );
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("a")).toBeNull();
    expect(container).toHaveTextContent("rel proto data js mail /root.png");
  });

  it("never nests anchors when an image sits inside a link", () => {
    const { container } = render(
      <Markdown>
        {"[![badge](https://img.example/b.png)](https://example.com) [![](https://img.example/c.png)](https://example.org)"}
      </Markdown>,
    );
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("a a")).toBeNull();
    expect(screen.getAllByRole("link").map((l) => [l.getAttribute("href"), l.textContent])).toEqual([
      ["https://example.com", "badge"],
      ["https://example.org", "https://img.example/c.png"],
    ]);
  });

  it("renders links with any other scheme as non-clickable text (javascript:, data:, mixed case)", () => {
    const { container } = render(
      <Markdown>{"[js](javascript:alert(1)) [data](data:text/html;base64,AAAA) [vb](vbscript:x) [mixed](JaVaScRiPt:alert(1))"}</Markdown>,
    );
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(container.querySelector("a")).toBeNull();
    expect(container).toHaveTextContent("js");
    expect(container).toHaveTextContent("mixed");
  });
});
