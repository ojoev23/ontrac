import type { NextConfig } from "next";

const config: NextConfig = {
  devIndicators: false,
  logging: { incomingRequests: { ignore: [/\/oauth\/snaptrade\/callback(?:\?|$)/] } },
};

export default config;
