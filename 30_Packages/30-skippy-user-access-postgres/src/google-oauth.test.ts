import { Effect, Option, Redacted } from "effect";
import { describe, expect, test } from "vite-plus/test";
import { makeGoogleOAuth } from "./google-oauth";
import { type FakeReply, fakeHttp, fakeIdToken } from "./testing";

const config = {
  clientId: "client-1",
  clientSecret: Redacted.make("shh"),
  redirectUri: "http://localhost:5173/accounts/google/callback",
};

const redeem = (reply: FakeReply) => {
  const http = fakeHttp(() => reply);
  return { http, run: makeGoogleOAuth(config, http.layer).redeem("the-code") };
};

describe("Google OAuth", () => {
  test("redeems a code for the refresh token, the granted scopes and the email", async () => {
    const { http, run } = redeem({
      status: 200,
      body: {
        access_token: "ya29.x",
        expires_in: 3599,
        refresh_token: "1//refresh",
        scope:
          "openid https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/userinfo.email",
        token_type: "Bearer",
        id_token: fakeIdToken({ iss: "https://accounts.google.com", email: "pat@example.com" }),
      },
    });
    const grant = await Effect.runPromise(run);
    expect(grant.email).toBe("pat@example.com");
    expect(grant.scopes).toEqual([
      "openid",
      "https://www.googleapis.com/auth/calendar.readonly",
      "https://www.googleapis.com/auth/userinfo.email",
    ]);
    expect(Option.map(grant.refreshToken, Redacted.value)).toEqual(Option.some("1//refresh"));

    const [request] = http.seen;
    expect(request?.method).toBe("POST");
    expect(request?.url.toString()).toBe("https://oauth2.googleapis.com/token");
    expect(Object.fromEntries(new URLSearchParams(request?.body))).toEqual({
      grant_type: "authorization_code",
      code: "the-code",
      client_id: "client-1",
      client_secret: "shh",
      redirect_uri: config.redirectUri,
    });
  });

  test("no refresh token is none", async () => {
    const grant = await Effect.runPromise(
      redeem({
        status: 200,
        body: { scope: "openid", id_token: fakeIdToken({ email: "pat@example.com" }) },
      }).run,
    );
    expect(Option.isNone(grant.refreshToken)).toBe(true);
  });

  test("invalid_grant is bad credentials", async () => {
    const error = await Effect.runPromise(
      Effect.flip(
        redeem({ status: 400, body: { error: "invalid_grant", error_description: "Bad Request" } })
          .run,
      ),
    );
    expect(error).toMatchObject({ _tag: "CredentialsRejected", reason: "bad-credentials" });
  });

  test("503, a network error or a garbled reply mean Google is unavailable", async () => {
    for (const reply of [
      { status: 503, body: "busy" },
      "network-error",
      { status: 200, body: { scope: "openid", id_token: "not-a-jwt" } },
    ] as const) {
      const error = await Effect.runPromise(Effect.flip(redeem(reply).run));
      expect(error).toMatchObject({ reason: "provider-unavailable" });
    }
  });

  test("revoke sends the token in the body and reports whether Google confirmed", async () => {
    const ok = fakeHttp(() => ({ status: 200 }));
    expect(
      await Effect.runPromise(makeGoogleOAuth(config, ok.layer).revoke(Redacted.make("1//r"))),
    ).toBe(true);
    expect(ok.seen[0]?.url.search).toBe("");
    expect(ok.seen[0]?.body).toBe("token=1%2F%2Fr");
    const down = fakeHttp(() => "network-error");
    expect(
      await Effect.runPromise(makeGoogleOAuth(config, down.layer).revoke(Redacted.make("1//r"))),
    ).toBe(false);
  });
});
