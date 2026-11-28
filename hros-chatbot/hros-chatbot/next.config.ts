import path from "path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  allowedDevOrigins: ["*.run.app", "localhost", "127.0.0.1"],
  serverExternalPackages: ["pg", "firebase-admin", "@google/genai"],
  turbopack: {
    root: path.resolve(__dirname, "../.."),
  },
  experimental: {
    externalDir: true,
  },
};

export default nextConfig;
