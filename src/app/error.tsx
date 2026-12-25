"use client";
import { Stick } from "@/components/stick";
import "@/components/notice.css";

export default function Problem({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <main className="notice">
    <Stick cents={0} seed="nothing" length={700} />
    <h1>This page broke</h1>
    <p>Nothing was charged and nothing was accepted by this. What you did before is saved.{error.digest && ` Report number: ${error.digest}`}</p>
    <button className="button" onClick={reset}>Try again</button>
  </main>;
}
