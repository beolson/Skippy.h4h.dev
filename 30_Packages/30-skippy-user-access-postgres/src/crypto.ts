import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { Data, Effect, Redacted } from "effect";

/** A ciphertext could not be opened, or a key could not be read. Never carries the plaintext. */
export class CipherError extends Data.TaggedError("CipherError")<{
  readonly reason: "bad-key" | "malformed" | "unknown-key" | "tampered";
}> {}

/** An application key: an id, carried in every ciphertext, and 32 bytes of key material. */
export interface CipherKey {
  readonly id: string;
  readonly key: Redacted.Redacted<Uint8Array>;
}

/** Authenticated encryption of short strings: credentials and the OAuth state. */
export interface Cipher {
  readonly encrypt: (plaintext: string) => Effect.Effect<string>;
  readonly decrypt: (ciphertext: string) => Effect.Effect<string, CipherError>;
}

const version = "v1";
const algorithm = "aes-256-gcm";

/**
 * Derives a key from the secret configured in `CREDENTIALS_KEY`: any random string of at least 32
 * characters (`openssl rand -base64 32`, or a value Aspire generates). HKDF-SHA256 turns it into
 * the 32 bytes AES-256 needs, so the secret's format doesn't matter, only its randomness.
 */
export const keyFromSecret = (
  id: string,
  secret: Redacted.Redacted<string>,
): Effect.Effect<CipherKey, CipherError> =>
  Redacted.value(secret).length >= 32 && /^[\w.-]+$/.test(id)
    ? Effect.sync(() => ({
        id,
        key: Redacted.make(
          new Uint8Array(hkdfSync("sha256", Redacted.value(secret), "", "skippy credentials", 32)),
        ),
      }))
    : Effect.fail(new CipherError({ reason: "bad-key" }));

/**
 * AES-256-GCM with node:crypto. A ciphertext is `v1.<key id>.<iv>.<tag>.<data>` (base64url), so the
 * key can be rotated: `current` encrypts, and any of `keys` decrypts what carries its id.
 */
export const makeCipher = (current: CipherKey, older: ReadonlyArray<CipherKey> = []): Cipher => {
  const keys = new Map([...older, current].map((each) => [each.id, each.key] as const));
  return {
    encrypt: (plaintext) =>
      Effect.sync(() => {
        const iv = randomBytes(12);
        const cipher = createCipheriv(algorithm, Redacted.value(current.key), iv);
        const data = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
        const tag = cipher.getAuthTag();
        return [version, current.id, iv, tag, data]
          .map((part) => (typeof part === "string" ? part : part.toString("base64url")))
          .join(".");
      }),
    decrypt: (ciphertext) =>
      Effect.suspend(() => {
        const parts = ciphertext.split(".");
        const [v, keyId, iv, tag, data] = parts;
        if (
          parts.length !== 5 ||
          v !== version ||
          keyId === undefined ||
          iv === undefined ||
          tag === undefined ||
          data === undefined
        ) {
          return Effect.fail(new CipherError({ reason: "malformed" }));
        }
        const key = keys.get(keyId);
        if (key === undefined) return Effect.fail(new CipherError({ reason: "unknown-key" }));
        return Effect.try({
          try: () => {
            const decipher = createDecipheriv(
              algorithm,
              Redacted.value(key),
              Buffer.from(iv, "base64url"),
            );
            decipher.setAuthTag(Buffer.from(tag, "base64url"));
            return Buffer.concat([
              decipher.update(Buffer.from(data, "base64url")),
              decipher.final(),
            ]).toString("utf8");
          },
          catch: () => new CipherError({ reason: "tampered" }),
        });
      }),
  };
};
