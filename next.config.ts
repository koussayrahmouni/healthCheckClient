// next.config.ts
import type { NextConfig } from "next";

// Must be set before Next.js initializes — not inside the config object
process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";

const nextConfig: NextConfig = {
  // your existing config
};

export default nextConfig;