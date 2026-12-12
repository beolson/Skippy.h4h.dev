import { Effect, Redacted } from "effect";
import { describe, expect, test } from "vite-plus/test";
import { keyFromSecret, makeCipher } from "./crypto";
import { testKey } from "./testing";

describe("crypto", () => {
  test("a ciphertext opens to what was sealed, and carries its version and key id", async () => {
    const cipher = makeCipher(testKey("k1"));
    const sealed = await Effect.runPromise(cipher.encrypt("refresh-token"));
    expect(sealed).toMatch(/^v1\.k1\.[\w-]+\.[\w-]+\.[\w-]+$/);
    expect(sealed).not.toContain("refresh-token");
    expect(await Effect.runPromise(cipher.decrypt(sealed))).toBe("refresh-token");
  });

  test("the same plaintext seals differently each time", async () => {
    const cipher = makeCipher(testKey());
    const [a, b] = await Effect.runPromise(Effect.all([cipher.encrypt("x"), cipher.encrypt("x")]));
    expect(a).not.toBe(b);
  });

  test("a tampered ciphertext is refused", async () => {
    const cipher = makeCipher(testKey());
    const sealed = await Effect.runPromise(cipher.encrypt("secret"));
    const parts = sealed.split(".");
    const data = Buffer.from(parts[4] ?? "", "base64url");
    data[0] = (data[0] ?? 0) ^ 1;
    parts[4] = data.toString("base64url");
    const error = await Effect.runPromise(Effect.flip(cipher.decrypt(parts.join("."))));
    expect(error).toMatchObject({ _tag: "CipherError", reason: "tampered" });
  });

  test("garbage is malformed", async () => {
    const error = await Effect.runPromise(Effect.flip(makeCipher(testKey()).decrypt("nonsense")));
    expect(error.reason).toBe("malformed");
  });

  test("a ciphertext under an unknown key id is refused; an older key still opens its own", async () => {
    const old = testKey("k1");
    const sealed = await Effect.runPromise(makeCipher(old).encrypt("secret"));
    const error = await Effect.runPromise(Effect.flip(makeCipher(testKey("k2")).decrypt(sealed)));
    expect(error.reason).toBe("unknown-key");
    const rotated = makeCipher(testKey("k2"), [old]);
    expect(await Effect.runPromise(rotated.decrypt(sealed))).toBe("secret");
  });

  test("a secret needs 32 characters, and the same secret gives the same key", async () => {
    const short = Redacted.make("too-short");
    const error = await Effect.runPromise(Effect.flip(keyFromSecret("k1", short)));
    expect(error.reason).toBe("bad-key");
    const secret = Redacted.make(Buffer.alloc(32, 7).toString("base64"));
    const key = await Effect.runPromise(keyFromSecret("k1", secret));
    expect(key.id).toBe("k1");
    expect(Redacted.value(key.key)).toHaveLength(32);
    const again = makeCipher(await Effect.runPromise(keyFromSecret("k1", secret)));
    const sealed = await Effect.runPromise(makeCipher(key).encrypt("secret"));
    expect(await Effect.runPromise(again.decrypt(sealed))).toBe("secret");
  });
});
