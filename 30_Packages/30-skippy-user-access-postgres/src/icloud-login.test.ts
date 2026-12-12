import { Effect, Redacted } from "effect";
import { describe, expect, test } from "vite-plus/test";
import { makeICloudLogin } from "./icloud-login";
import { type FakeReply, fakeHttp } from "./testing";

const check = (reply: FakeReply) => {
  const http = fakeHttp(() => reply);
  const run = makeICloudLogin(http.layer).check(
    "me@icloud.com",
    Redacted.make("abcd-efgh-ijkl-mnop"),
  );
  return { http, run };
};

describe("iCloud login", () => {
  test("207 proves the login, with one PROPFIND for the principal", async () => {
    const { http, run } = check({ status: 207, body: "<multistatus/>" });
    await Effect.runPromise(run);
    expect(http.seen).toHaveLength(1);
    const [request] = http.seen;
    expect(request?.method).toBe("PROPFIND");
    expect(request?.url.toString()).toBe("https://caldav.icloud.com/");
    expect(request?.headers["depth"]).toBe("0");
    expect(request?.headers["authorization"]).toBe(
      `Basic ${Buffer.from("me@icloud.com:abcd-efgh-ijkl-mnop").toString("base64")}`,
    );
    expect(request?.body).toContain("current-user-principal");
  });

  test("401 and 403 are bad credentials", async () => {
    for (const status of [401, 403]) {
      const error = await Effect.runPromise(Effect.flip(check({ status }).run));
      expect(error).toMatchObject({ _tag: "CredentialsRejected", reason: "bad-credentials" });
    }
  });

  test("a network error or another status means iCloud is unavailable", async () => {
    for (const reply of ["network-error", { status: 503 }] as const) {
      const error = await Effect.runPromise(Effect.flip(check(reply).run));
      expect(error).toMatchObject({ reason: "provider-unavailable" });
    }
  });
});
