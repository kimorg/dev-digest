/* A tiny in-memory URL for tests that mock `next/navigation`: `replace` / `push`
   change what `useSearchParams` returns, so a screen that keeps state in the URL
   behaves as in the app. Use: `vi.mock("next/navigation", async () =>
   (await import("@/test/navigation")).navigationMock())`. */
import React from "react";
import { vi } from "vitest";

let current = "/";
let params: Record<string, string> = {};
const listeners = new Set<() => void>();

function go(href: string) {
  current = href;
  listeners.forEach((l) => l());
}

export const nav = {
  push: vi.fn((href: string) => go(href)),
  replace: vi.fn((href: string) => go(href)),
  /** Start a test at `url` with these route params. */
  reset(url: string, routeParams: Record<string, string>) {
    current = url;
    params = routeParams;
    nav.push.mockClear();
    nav.replace.mockClear();
  },
  url: () => current,
  search: () => new URLSearchParams(current.split("?")[1] ?? ""),
};

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

function useUrl() {
  return React.useSyncExternalStore(subscribe, nav.url, nav.url);
}

export function navigationMock() {
  return {
    useParams: () => params,
    useRouter: () => ({ push: nav.push, replace: nav.replace, prefetch: () => {} }),
    usePathname: () => useUrl().split("?")[0],
    useSearchParams: () => {
      const qs = useUrl().split("?")[1] ?? "";
      return React.useMemo(() => new URLSearchParams(qs), [qs]);
    },
  };
}
