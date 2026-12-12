/** Fakes for the tests. Not exported from the package. */
import { randomBytes } from "node:crypto";
import { Effect, Layer, Redacted } from "effect";
import { HttpClient, HttpClientError, HttpClientResponse } from "effect/http";
import { type CipherKey, makeCipher } from "./crypto";

/** What the fake server saw. */
export interface SeenRequest {
  readonly method: string;
  readonly url: URL;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

/** A reply, or `"network-error"` to fail as if the host could not be reached. */
export type FakeReply = { readonly status: number; readonly body?: unknown } | "network-error";

/** An HttpClient layer that answers every request with `reply` and records what it was sent. */
export const fakeHttp = (reply: (request: SeenRequest) => FakeReply) => {
  const seen: Array<SeenRequest> = [];
  const layer = Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request, url) => {
      const body =
        request.body._tag === "Uint8Array" ? new TextDecoder().decode(request.body.body) : "";
      const each = { method: request.method, url, headers: request.headers, body };
      seen.push(each);
      const answer = reply(each);
      if (answer === "network-error") {
        return Effect.fail(
          new HttpClientError.HttpClientError({
            reason: new HttpClientError.TransportError({ request, description: "unreachable" }),
          }),
        );
      }
      const text =
        answer.body === undefined
          ? null
          : typeof answer.body === "string"
            ? answer.body
            : JSON.stringify(answer.body);
      return Effect.succeed(
        HttpClientResponse.fromWeb(request, new Response(text, { status: answer.status })),
      );
    }),
  );
  return { layer, seen };
};

export const testKey = (id = "k1"): CipherKey => ({
  id,
  key: Redacted.make(new Uint8Array(randomBytes(32))),
});

export const testCipher = (key: CipherKey = testKey()) => makeCipher(key);

/** An unsigned JWT whose payload is `payload`: enough for code that only reads it. */
export const fakeIdToken = (payload: object) =>
  ["e30", Buffer.from(JSON.stringify(payload)).toString("base64url"), "sig"].join(".");
