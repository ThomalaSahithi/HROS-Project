import path from "path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: ["pg", "firebase-admin"],
  turbopack: {
    root: path.resolve(__dirname, "../.."),
  },
  experimental: {
    externalDir: true,
  },
};

export default nextConfig;
