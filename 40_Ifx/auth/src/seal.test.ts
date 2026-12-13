import { describe, expect, test } from "vite-plus/test";
import { makeSealer } from "./seal";

const secret = "a-random-secret-of-at-least-32-characters";

describe("makeSealer", () => {
  test("a sealed payload unseals to itself", async () => {
    const sealer = makeSealer(secret, "session");
    const sealed = await sealer.seal({ memberId: 7, objectId: "oid" }, 60);
    expect(sealed).not.toContain("oid");
    expect(await sealer.unseal(sealed)).toEqual({ memberId: 7, objectId: "oid" });
  });

  test("a changed, foreign, expired or missing cookie unseals to nothing", async () => {
    const sealer = makeSealer(secret, "session");
    const sealed = await sealer.seal({ memberId: 7 }, 60);
    const flipped = sealed.slice(0, -2) + (sealed.endsWith("A") ? "BB" : "AA");
    expect(await sealer.unseal(flipped)).toBeUndefined();
    expect(await makeSealer(`${secret}!`, "session").unseal(sealed)).toBeUndefined();
    expect(await makeSealer(secret, "sign-in").unseal(sealed)).toBeUndefined();
    expect(await sealer.unseal(await sealer.seal({ memberId: 7 }, -1))).toBeUndefined();
    expect(await sealer.unseal(undefined)).toBeUndefined();
    expect(await sealer.unseal("garbage")).toBeUndefined();
  });

  test("a short secret is refused", () => {
    expect(() => makeSealer("short", "session")).toThrow("32 characters");
  });
});
