import { createHash, randomBytes, randomUUID } from "node:crypto";

export const newId = () => randomUUID();
/** 256 random bits. Guessing one is not a thing that happens. */
export const newToken = () => randomBytes(32).toString("base64url");
/** What the database keeps. A plain hash is enough, because the token is random and not a password. */
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
export const looksLikeToken = (token: string) => /^[\w-]{43}$/.test(token);
