import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site";

// Private pages say "noindex" themselves. Listing their addresses here would only point at them.
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", allow: "/" }, sitemap: `${siteUrl()}/sitemap.xml` };
}
