import type { Metadata } from "next";
import Link from "next/link";
import { Stick } from "@/components/stick";
import "@/components/notice.css";

export const metadata: Metadata = { title: "Nothing here" };

export default function NotFound() {
  return <main className="notice">
    <Stick cents={0} seed="nothing" length={700} />
    <h1>There is nothing here</h1>
    <p>The address is wrong, or the page belongs to a demo that has ended.</p>
    <Link className="button" href="/">To the first page</Link>
  </main>;
}
