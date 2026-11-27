import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: ["pg", "firebase-admin"],
  experimental: {
    externalDir: true,
  },
};

export default nextConfig;
