import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "./db";
import { workspaceOf } from "./demo";
import { findQuote, type Quote } from "./quotes";
import { siteUrl } from "./site";

export const OWNER = "counterfoil_owner", BACK = "counterfoil_back";
export const cookie = (maxAge: number) => ({ httpOnly: true, sameSite: "lax", secure: siteUrl().startsWith("https:"), path: "/", maxAge }) as const;

/** The workspace of the visitor's cookie. This stands where a login belongs. */
export const visitorWorkspace = async () => workspaceOf(db(), (await cookies()).get(OWNER)?.value, new Date());

/** For every page and action of the owner. */
export async function ownerWorkspace() {
  const workspace = await visitorWorkspace();
  if (!workspace) redirect("/?ended=1#try");
  return workspace;
}
/** Another workspace's quote and one that doesn't exist look the same. */
export async function ownerQuote(id: string): Promise<Quote | undefined> {
  return await findQuote(db(), id, (await ownerWorkspace()).id);
}

/** For limits only. The last entry is the one our own proxy added, a visitor can invent the others. */
export const visitorAddress = async () => (await headers()).get(process.env.CLIENT_IP_HEADER || "x-forwarded-for")?.split(",").at(-1)?.trim() || "local";

/** Inside the page that shows both sides. Known before anything is drawn, so the demo bar never flashes there. */
export const inFrame = async () => (await headers()).get("sec-fetch-dest") === "iframe";
