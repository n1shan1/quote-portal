import { COMPANY } from "@/lib/company";
import { Stick } from "./stick";
import "./notice.css";

/** Says that a link leads nowhere, and nothing about any quote. */
export const LinkProblem = ({ ended }: { ended: boolean }) => <main className="notice">
  <Stick cents={0} seed="nothing" length={700} />
  <h1>{ended ? "This link has ended" : "This link doesn’t lead to a quote"}</h1>
  <p>{ended ? "Private links stop working after a while, or when the company turns them off." : "Maybe a part of it was cut off. Copy the whole link from your message and try again."}</p>
  <p>Ask {COMPANY.name} for a new link: <a href={COMPANY.phone.href}>{COMPANY.phone.text}</a></p>
</main>;
