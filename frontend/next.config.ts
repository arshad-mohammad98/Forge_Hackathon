import type { NextConfig } from "next";

const backendInternalUrl = (
  process.env.BACKEND_INTERNAL_URL || "http://127.0.0.1:8000"
).replace(/\/+$/, "");

function parseAllowedDevOrigins(raw: string | undefined): string[] {
  if (!raw) return [];
  const entries = raw
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => {
      // Normalize accidental full URLs (e.g. https://foo.trycloudflare.com/ -> foo.trycloudflare.com).
      if (item.includes("://")) {
        try {
          return new URL(item).host;
        } catch {
          return item;
        }
      }
      return item.replace(/\/+$/, "");
    })
    .filter(Boolean);
  return Array.from(new Set(entries));
}

const allowedDevOrigins = parseAllowedDevOrigins(
  process.env.ALLOWED_DEV_ORIGINS
);

const nextConfig: NextConfig = {
  /* config options here */
  agentRules: false,
  experimental: {
    agentUpgrade: false,
  },
  cacheComponents: true,
  partialPrefetching: true,
  ...(allowedDevOrigins.length > 0 ? { allowedDevOrigins } : {}),
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${backendInternalUrl}/api/:path*`,
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
