import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Checkout } from "@/components/checkout";
import { usesStripe } from "@/lib/pay";
import { sessionOf, simulatorDb } from "@/lib/pay/simulator";

export const metadata: Metadata = { title: "Simulated payment page" };

export default async function CheckoutPage({ params }: { params: Promise<{ id: string }> }) {
  const session = usesStripe() ? undefined : await sessionOf(simulatorDb(), (await params).id);
  if (!session) notFound();
  return <Checkout id={session.id} title={session.title} cents={session.cents} cancelUrl={session.cancelUrl} successUrl={session.successUrl} done={session.status === "complete"} />;
}
