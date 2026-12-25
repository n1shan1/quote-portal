/** The address of this site, for links the server writes and for the simulator's calls. Never taken from a request. */
export const siteUrl = () => (process.env.SITE_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : `http://localhost:${process.env.PORT || 3020}`)).replace(/\/$/, "");
