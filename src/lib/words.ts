import { COMPANY } from "./company";
import { type PricedLine, shortMoney } from "./money";

// Shared by the server and the browser, so nothing here may touch the database.
export type Line = PricedLine & { position: number; name: string; detail: string; unit: string };
export type Message = { id: string; sender: "customer" | "owner"; kind: "question" | "change" | "answer"; body: string; at: string };

/** The sentence next to the checkbox. The browser shows it, the server writes it into the record. */
export const consentText = (quote: number, version: number, total: number, deposit: number) =>
  `I accept version ${version} of quote ${quote} from ${COMPANY.name} for ${shortMoney(total)}, with a deposit of ${shortMoney(deposit)}. Typing my name here counts as my signature.`;
