"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

/** Asks a tiny address every two seconds whether something happened, and only then loads the page again. Rests while the tab is hidden. */
export function usePulse(address: string, known: string, onChange: (now: string) => void) {
  useEffect(() => {
    let timer = 0, stopped = false;
    const look = async () => {
      if (!document.hidden) {
        const now = await fetch(address, { cache: "no-store" }).then((answer) => (answer.ok ? answer.text() : known)).catch(() => known);
        if (stopped) return;
        if (now !== known) return onChange(now);
      }
      timer = window.setTimeout(look, 2000);
    };
    timer = window.setTimeout(look, 2000);
    return () => { stopped = true; clearTimeout(timer); };
  }, [address, known, onChange]);
}

export function Live({ address, known }: { address: string; known: string }) {
  const router = useRouter();
  const [refresh] = useState(() => () => router.refresh());
  usePulse(address, known, refresh);
  return null;
}

/** For a customer who is reading: a new version is announced, and never swapped under their eyes. */
export function LiveOffer({ address, known }: { address: string; known: string }) {
  const router = useRouter();
  const [seen, setSeen] = useState<string | null>(null);
  const [notice] = useState(() => (now: string) => { if (now.split("/")[0] === known.split("/")[0]) router.refresh(); else setSeen(now); });
  usePulse(address, seen ?? known, notice);
  if (!seen || seen === known) return null;
  return <div className="news" role="status">
    <p>There is a newer version of this quote.</p>
    <button className="button small wood" onClick={() => { setSeen(null); router.refresh(); scrollTo({ top: 0 }); }}>Show it</button>
  </div>;
}
