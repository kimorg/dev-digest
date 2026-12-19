import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

/* API base URL = `${API_HOST}:${API_PORT}`. No default host in code: both come
   from the environment (client/.env, CI, scripts). Next loads .env before this
   file, and NEXT_PUBLIC_API_BASE is inlined into the browser bundle at build
   time — so a missing value must stop `next dev` / `next build` here. */
function apiBase() {
  const host = process.env.API_HOST?.trim().replace(/\/+$/, "");
  const port = process.env.API_PORT?.trim();
  const missing = [!host && "API_HOST", !port && "API_PORT"].filter(Boolean);
  if (missing.length > 0) {
    throw new Error(
      `[devdigest/web] ${missing.join(" and ")} not set — API_HOST is scheme + host without port, ` +
        "API_PORT is the API port (see client/.env.example)",
    );
  }
  return `${host}:${port}`;
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  env: {
    NEXT_PUBLIC_API_BASE: apiBase(),
  },
};

export default withNextIntl(nextConfig);
