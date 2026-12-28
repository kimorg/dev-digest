import React from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

const SAFE_SCHEME_RE = /^https?:/i;

/** Only http and https links are clickable (app-wide). `mailto:`, relative, `#anchor`
    and every other scheme render as plain text. */
function isSafeHref(href: string | undefined): boolean {
  return SAFE_SCHEME_RE.test((href ?? "").trim());
}

/** True inside an `<a>`, where a second anchor must not be nested. */
const InLink = React.createContext(false);

function SafeLink({ href, children }: { href?: string; children?: React.ReactNode }) {
  if (!isSafeHref(href)) return <span>{children}</span>;
  return (
    <a href={href} style={{ color: "var(--accent-text)", textDecoration: "underline" }}>
      <InLink.Provider value>{children}</InLink.Provider>
    </a>
  );
}

/** Images are never loaded: the text is model- or repo-written, and fetching its URL
    would leak to whoever chose it. An image is a link to its source instead. */
function ImageAsLink({ src, alt }: { src?: unknown; alt?: string }) {
  const inLink = React.useContext(InLink);
  const url = typeof src === "string" ? src : "";
  const label = alt || url;
  return inLink ? <span>{label}</span> : <SafeLink href={url}>{label}</SafeLink>;
}

/** Markdown renderer (replaces prototype mdLite). Inline + GFM. */
export function Markdown({ children }: { children?: string | null }) {
  if (!children) return null;
  return (
    <div className="dd-md" style={{ fontSize: "inherit", lineHeight: 1.55 }}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          p: ({ children }) => <p style={{ margin: "0 0 10px" }}>{children}</p>,
          strong: ({ children }) => (
            <strong style={{ fontWeight: 650, color: "var(--text-primary)" }}>{children}</strong>
          ),
          code: ({ children }) => (
            <code
              className="mono"
              style={{
                fontSize: "0.92em",
                padding: "1px 6px",
                borderRadius: 4,
                background: "var(--bg-hover)",
                color: "var(--accent-text)",
              }}
            >
              {children}
            </code>
          ),
          a: ({ children, href }) => <SafeLink href={href}>{children}</SafeLink>,
          img: ({ src, alt }) => <ImageAsLink src={src} alt={alt} />,
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
