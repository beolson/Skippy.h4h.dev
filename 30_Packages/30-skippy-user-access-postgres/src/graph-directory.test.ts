import { Effect, Redacted } from "effect";
import { describe, expect, test } from "vite-plus/test";
import { isReservedEmail, makeGraphDirectory } from "./graph-directory";
import { fakeHttp, type FakeReply, type SeenRequest } from "./testing";

const config = {
  tenantId: "tenant-1",
  clientId: "client-1",
  clientSecret: Redacted.make("shh"),
  appUrl: "http://localhost:5180/",
};

/** A Graph that hands out tokens, and answers everything else with `reply`. */
const graph = (reply: (request: SeenRequest) => FakeReply) =>
  fakeHttp((request) =>
    request.url.hostname === "login.microsoftonline.com"
      ? { status: 200, body: { access_token: "token-1", expires_in: 3600 } }
      : reply(request),
  );

describe("the Graph directory", () => {
  test("invites a guest: Entra sends the invitation, and the user's object id comes back", async () => {
    const http = graph(() => ({ status: 201, body: { invitedUser: { id: "oid-1" } } }));
    const directory = await Effect.runPromise(makeGraphDirectory(config, http.layer));
    const id = await Effect.runPromise(directory.invite("kid@household.dev", "Kid"));
    expect(id).toBe("oid-1");

    const [token, invitation] = http.seen;
    expect(token?.url.toString()).toBe(
      "https://login.microsoftonline.com/tenant-1/oauth2/v2.0/token",
    );
    expect(Object.fromEntries(new URLSearchParams(token?.body))).toEqual({
      grant_type: "client_credentials",
      client_id: "client-1",
      client_secret: "shh",
      scope: "https://graph.microsoft.com/.default",
    });
    expect(invitation?.url.toString()).toBe("https://graph.microsoft.com/v1.0/invitations");
    expect(invitation?.headers["authorization"]).toBe("Bearer token-1");
    expect(JSON.parse(invitation?.body ?? "")).toEqual({
      invitedUserEmailAddress: "kid@household.dev",
      invitedUserDisplayName: "Kid",
      inviteRedirectUrl: "http://localhost:5180/",
      sendInvitationMessage: true,
    });

    // The token is reused until it nearly expires.
    await Effect.runPromise(directory.invite("other@household.dev", "Other"));
    expect(
      http.seen.filter((each) => each.url.hostname === "login.microsoftonline.com"),
    ).toHaveLength(1);
  });

  test("a refused invitation carries Graph's message", async () => {
    const http = graph(() => ({
      status: 403,
      body: { error: { message: "Insufficient privileges." } },
    }));
    const directory = await Effect.runPromise(makeGraphDirectory(config, http.layer));
    const error = await Effect.runPromise(
      Effect.flip(directory.invite("kid@household.dev", "Kid")),
    );
    expect(error.message).toBe("Entra didn't accept the invitation. Insufficient privileges.");
  });

  test("removes guests, but never a member of the tenant", async () => {
    const types: Record<string, string> = { guest: "Guest", staff: "Member" };
    const http = graph((request) => {
      const id = request.url.pathname.split("/").at(-1) ?? "";
      if (request.method === "GET") {
        return id in types ? { status: 200, body: { userType: types[id] } } : { status: 404 };
      }
      return { status: 204 };
    });
    const directory = await Effect.runPromise(makeGraphDirectory(config, http.layer));
    await Effect.runPromise(directory.remove("guest"));
    await Effect.runPromise(directory.remove("staff"));
    await Effect.runPromise(directory.remove("gone"));
    const deletes = http.seen.filter((each) => each.method === "DELETE");
    expect(deletes.map((each) => each.url.pathname)).toEqual(["/v1.0/users/guest"]);
  });
});

test("reserved test addresses are never sent to Entra", () => {
  expect(isReservedEmail("kid-1@skippy.test")).toBe(true);
  expect(isReservedEmail("a@example.com")).toBe(true);
  expect(isReservedEmail("a@mail.example.org")).toBe(true);
  expect(isReservedEmail("a@x.invalid")).toBe(true);
  expect(isReservedEmail("someone@gmail.com")).toBe(false);
  expect(isReservedEmail("someone@testing.com")).toBe(false);
});
