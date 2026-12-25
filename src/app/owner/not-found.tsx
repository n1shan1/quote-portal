import Link from "next/link";

export default function OwnerNotFound() {
  return <><h1>This quote isn’t here</h1><p>It may belong to another demo, or the demo has ended.</p><p><Link className="button small" href="/owner">Show my quotes</Link></p></>;
}
