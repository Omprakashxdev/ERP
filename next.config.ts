import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  experimental: {
    // Visual plan uploads allow 15MB files (MAX_PLAN_BYTES); the 1MB
    // Server Action default 413s every real drawing before it reaches
    // the upload handler. 25MB leaves headroom for multipart overhead
    // and stays under nginx client_max_body_size (50M on erp.adelphostech.com).
    serverActions: { bodySizeLimit: "25mb" },
    proxyClientMaxBodySize: "25mb",
  },
};

export default nextConfig;
