import type { NextConfig } from "next";

const securityHeaders = [
  // No other site may show this one in a frame, so a click can't be hijacked.
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  // exceljs only runs in the browser. Left out of the server bundle because its zip
  // dependency has an optional AWS import the bundler can't resolve.
  serverExternalPackages: ["pdf-parse", "pdfjs-dist", "exceljs"],
  outputFileTracingIncludes: {
    '/api/syllabus/parse': ['./node_modules/pdfjs-dist/legacy/build/**/*'],
  },
  headers: async () => [{ source: "/:path*", headers: securityHeaders }],
};

export default nextConfig;
