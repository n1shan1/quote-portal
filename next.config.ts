import type { NextConfig } from "next";

const dev = process.env.NODE_ENV === "development";

// Inline scripts are allowed because Next.js adds its own to every page.
// A form may lead to Stripe's payment page, once Stripe is switched on.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self'",
  "connect-src 'self'",
  "frame-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https://checkout.stripe.com",
  "frame-ancestors 'self'",
].join("; ");

const nextConfig: NextConfig = {
  poweredByHeader: false,
  devIndicators: false,
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        { key: "Content-Security-Policy", value: csp },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        { key: "Strict-Transport-Security", value: "max-age=31536000" },
      ],
    },
    // A private link must not travel to another site in a referrer, or end up in a search engine.
    // Not "no-referrer": with that, browsers also hide where a form comes from, and Next.js then refuses the forms of visitors without JavaScript.
    ...["/q/:path*", "/owner/:path*", "/checkout/:path*", "/try", "/paid"].map((source) => ({
      source,
      headers: [{ key: "Referrer-Policy", value: "same-origin" }, { key: "X-Robots-Tag", value: "noindex, nofollow" }],
    })),
  ],
};

export default nextConfig;
