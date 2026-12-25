import type { Metadata } from "next";
import { DraftForm } from "@/components/draft-form";
import { addDays, dateOf } from "@/lib/time";

export const metadata: Metadata = { title: "New quote" };

export default function NewPage() {
  const now = new Date();
  return <><h1>New quote</h1><DraftForm id={null} version={1} first={dateOf(addDays(now, 1))} start={{ title: "", scope: "", exclusions: "", deposit: 30, last: dateOf(addDays(now, 21)), lines: [{ name: "", detail: "", amount: "1", unit: "set", price: "", optional: false }] }} /></>;
}
