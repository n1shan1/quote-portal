"use server";
import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { accept } from "@/lib/accept";
import { db } from "@/lib/db";
import { provider, startDeposit } from "@/lib/pay";
import { ask, choose, countVisit, openLink } from "@/lib/quotes";
import { BACK, cookie } from "@/lib/session";
import { siteUrl } from "@/lib/site";

// Every action gets the token of the private link and looks everything else up. Nothing about a price is taken from the browser.
const Token = z.string().max(100), Ids = z.array(z.string().max(60)).max(60);

export async function visit(token: string) {
  countVisit(db(), Token.parse(token), new Date());
}

export async function saveOptions(token: string, versionId: string, chosen: string[]) {
  return choose(db(), Token.parse(token), z.string().max(60).parse(versionId), Ids.parse(chosen), new Date());
}

export type AcceptState = { reason: string; message: string; name: string } | null;
export async function acceptQuote(token: string, versionId: string, _: AcceptState, form: FormData): Promise<AcceptState> {
  const name = String(form.get("name") ?? "").slice(0, 200), chosen = Ids.parse(form.getAll("option")), version = z.string().max(60).parse(versionId);
  const result = accept(db(), {
    token: Token.parse(token), versionId: version, chosen,
    shownTotal: Number(form.get("shown")), name, agreed: form.get("agree") === "yes",
  }, new Date());
  // Without JavaScript, the page can't add up new options itself. They are remembered, and the page returns with the right total.
  if (!result.ok && result.reason === "total") choose(db(), token, version, chosen, new Date());
  refresh();
  return result.ok ? null : { reason: result.reason, message: result.message, name };
}

export type AskState = { ok: boolean; message: string; body: string } | null;
export async function sendMessage(token: string, _: AskState, form: FormData): Promise<AskState> {
  const body = String(form.get("body") ?? ""), result = ask(db(), Token.parse(token), form.get("kind") === "change" ? "change" : "question", body, new Date());
  if (result.ok) refresh();
  return result.ok ? { ok: true, message: "Sent. The answer will appear here.", body: "" } : { ok: false, message: result.message, body: body.slice(0, 2000) };
}

export async function payDeposit(token: string, _: string | null): Promise<string | null> {
  void _;
  const link = openLink(db(), Token.parse(token), new Date());
  if (!link.ok) return link.message;
  let url: string;
  try {
    const page = await startDeposit(db(), link.quoteId, provider(), { success: `${siteUrl()}/paid`, cancel: `${siteUrl()}/paid?way=back` }, new Date());
    if (!page.ok) return page.message;
    url = page.url;
  } catch (error) {
    console.error("The payment page didn't open", error);
    return "The payment page didn't open. Nothing was charged. Try again in a minute.";
  }
  (await cookies()).set(BACK, token, cookie(86_400));
  redirect(url);
}
