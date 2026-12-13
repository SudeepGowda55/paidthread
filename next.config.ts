import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  serverExternalPackages: ["pg"],
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default nextConfig;
