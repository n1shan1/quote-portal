import type { Metadata } from "next";
import Link from "next/link";
import { DemoBar } from "@/components/demo-bar";
import { Live } from "@/components/live";
import { COMPANY } from "@/lib/company";
import { db } from "@/lib/db";
import { pulse } from "@/lib/owner";
import { inFrame, ownerWorkspace } from "@/lib/session";
import "@/components/owner.css";

export const metadata: Metadata = { title: "Quotes", robots: { index: false, follow: false } };

export default async function OwnerLayout({ children }: { children: React.ReactNode }) {
  const workspace = await ownerWorkspace();
  return <>
    <a className="skip" href="#main">Skip to the content</a>
    {!(await inFrame()) && <DemoBar side="owner" />}
    <div className="owner">
      <header className="owner-head"><Link href="/owner"><strong>{COMPANY.name}</strong></Link><nav aria-label="Main"><Link href="/owner">Quotes</Link><Link className="button small wood" href="/owner/new">New quote</Link></nav></header>
      <main id="main">{children}</main>
    </div>
    <Live address="/owner/pulse" known={String(await pulse(db(), workspace.id))} />
  </>;
}
