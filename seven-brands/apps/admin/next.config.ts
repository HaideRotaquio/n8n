import type { NextConfig } from "next";
import { existsSync } from "node:fs";
import path from "node:path";

// Load the monorepo root .env so every app shares one config file in development.
const rootEnv = path.resolve(process.cwd(), "../../.env");
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
  // HTTPS only for a year once a browser has seen us over HTTPS (browsers ignore it on plain-HTTP localhost).
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
  // Minimal content policy: no plugins, no <base> hijacking, never framed by other sites.
  { key: "Content-Security-Policy", value: "base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self' https:" },
];

const config: NextConfig = {
  poweredByHeader: false,
  // Self-contained server for containers (see infrastructure/Dockerfile); traced from the monorepo root.
  output: "standalone",
  outputFileTracingRoot: path.resolve(process.cwd(), "../.."),
  transpilePackages: ["@sb/core", "@sb/db", "@sb/auth", "@sb/brands", "@sb/storage", "@sb/ui", "@sb/asset", "@sb/audio", "@sb/player", "@sb/rigs", "@sb/agents", "@sb/commerce"],
  serverExternalPackages: ["pg", "@anthropic-ai/sdk"],
  experimental: { authInterrupts: true },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default config;
