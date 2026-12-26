import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_FAST_PREVIEW: process.env.BOOTH_WEBSOCKETS ?? (process.env.VERCEL === "1" ? "1" : "0") },
  devIndicators: false,
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          {
            key: "Content-Security-Policy",
            value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'",
          },
        ],
      },
      {
        source: "/face-worker.js",
        headers: [
          {
            key: "Content-Security-Policy",
            value: "default-src 'none'; connect-src 'self'; script-src 'self' 'wasm-unsafe-eval'",
          },
        ],
      },
      {
        source: "/vision/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=86400" }],
      },
    ];
  },
};
export default nextConfig;
