import { createHash } from "node:crypto";
import { EncryptJWT, jwtDecrypt } from "jose";

/**
 * Seals small payloads, such as a session, for a cookie: encrypted and authenticated
 * (JWE, `dir` + `A256GCM`), with an expiry. A cookie that was changed, sealed with another key,
 * or has expired unseals to `undefined`.
 */
export interface Sealer {
  readonly seal: (payload: Record<string, unknown>, maxAgeSeconds: number) => Promise<string>;
  readonly unseal: (sealed: string | undefined) => Promise<Record<string, unknown> | undefined>;
}

/** The secret must be random and at least 32 characters; the key is its SHA-256. */
export const makeSealer = (secret: string, purpose: string): Sealer => {
  if (secret.length < 32) throw new Error("A sealing secret needs at least 32 characters.");
  const key = createHash("sha256").update(secret).digest();
  return {
    seal: (payload, maxAgeSeconds) =>
      new EncryptJWT(payload)
        .setProtectedHeader({ alg: "dir", enc: "A256GCM" })
        .setIssuedAt()
        .setExpirationTime(`${maxAgeSeconds}s`)
        .setAudience(purpose) // a cookie sealed for one purpose won't open as another
        .encrypt(key),
    unseal: async (sealed) => {
      if (!sealed) return undefined;
      try {
        const { payload } = await jwtDecrypt(sealed, key, { audience: purpose });
        const { iat: _iat, exp: _exp, aud: _aud, ...rest } = payload;
        return rest;
      } catch {
        return undefined;
      }
    },
  };
};
