"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { usesStripe } from "@/lib/pay";
import { pay, simulatorDb } from "@/lib/pay/simulator";

export async function payNow(_: string | null, form: FormData): Promise<string | null> {
  if (usesStripe()) return "This page belongs to the demo.";
  const card = z.enum(["works", "declined", "empty"]).safeParse(form.get("card")), delivery = z.enum(["normal", "late", "twice"]).safeParse(form.get("delivery"));
  if (!card.success) return "Choose one of the test cards.";
  const result = await pay(simulatorDb(), z.string().max(80).parse(form.get("session")), card.data, delivery.success ? delivery.data : "normal", new Date());
  if (!result.ok) return result.message;
  redirect(result.to);
}
