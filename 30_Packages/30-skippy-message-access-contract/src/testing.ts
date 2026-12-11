/**
 * The conformance suite every implementation of `MessageAccess` must pass. Each implementation
 * package runs it against its own layer.
 */
import { Effect, type Layer } from "effect";
import { describe, expect, test } from "vite-plus/test";
import { MessageAccess, type MessageRecord } from "./message-access";

export const describeMessageAccess = (
  name: string,
  layer: Layer.Layer<MessageAccess, unknown>,
  options: { readonly skip?: boolean } = {},
) =>
  describe.skipIf(options.skip ?? false)(`MessageAccess (${name})`, () => {
    test("migrates, stores, lists newest first and marks delivered", async () => {
      const suffix = crypto.randomUUID();
      const message = (recipient: string): MessageRecord => ({
        id: `${recipient}-${suffix}`,
        recipient,
        text: `Hello, ${recipient}!`,
        status: "pending",
      });

      const recent = await Effect.runPromise(
        Effect.gen(function* () {
          const access = yield* MessageAccess;
          yield* access.migrate();
          yield* access.store(message("first"));
          yield* Effect.sleep("5 millis");
          yield* access.store(message("second"));
          yield* access.markDelivered(`first-${suffix}`);
          return yield* access.listRecent(2);
        }).pipe(Effect.provide(layer)),
      );

      expect(recent.map((m) => [m.recipient, m.status])).toEqual([
        ["second", "pending"],
        ["first", "delivered"],
      ]);
    });
  });
