import { createHmac, timingSafeEqual } from "node:crypto";

export const TOLERANCE_SECONDS = 300;
const mac = (secret: string, seconds: string, body: string) => createHmac("sha256", secret).update(`${seconds}.${body}`).digest();

/** Signs a body the way Stripe does: https://docs.stripe.com/webhooks#verify-manually */
export function sign(body: string, secret: string, now: Date): string {
  const seconds = String(Math.floor(now.getTime() / 1000));
  return `t=${seconds},v1=${mac(secret, seconds, body).toString("hex")}`;
}

/** True when one of the secrets signed this exact body in the last five minutes. While a secret is replaced, there are two. */
export function signed(body: string, header: string | null, secrets: string[], now: Date): boolean {
  const entries = (header ?? "").split(",").map((entry) => entry.trim().split("=", 2));
  const seconds = entries.find(([key]) => key === "t")?.[1] ?? "";
  if (!/^\d+$/.test(seconds) || Math.abs(now.getTime() / 1000 - Number(seconds)) > TOLERANCE_SECONDS) return false;
  // Only v1 counts. Stripe also sends v0 for tests, and may add other entries.
  const given = entries.filter(([key]) => key === "v1").map(([, value]) => Buffer.from(value ?? "", "hex"));
  return secrets.filter(Boolean).some((secret) => {
    const expected = mac(secret, seconds, body);
    return given.some((one) => one.length === expected.length && timingSafeEqual(one, expected));
  });
}
