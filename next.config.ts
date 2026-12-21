import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // ffmpeg (conversione dei vocali in ogg/opus per WhatsApp): binario fuori dal bundle, incluso nella funzione dell'upload
  serverExternalPackages: ["@ffmpeg-installer/ffmpeg", "@ffmpeg-installer/linux-x64"],
  outputFileTracingIncludes: { "/api/whatsapp/media-send": ["./node_modules/@ffmpeg-installer/linux-x64/**"] },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
