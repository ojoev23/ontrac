import type { NextConfig } from "next";

const config: NextConfig = {
  allowedDevOrigins: ["127.0.0.1"],
  devIndicators: false,
  logging: { incomingRequests: { ignore: [/\/oauth\/snaptrade\/callback(?:\?|$)/] } },
};

export default config;
