import { DeliveryJob } from "@h4hkit/skippy-delivery-manager-contract";
import { FormattingEngine } from "@h4hkit/skippy-formatting-engine-contract";
import { IdUtility } from "@h4hkit/skippy-id-utility-contract";
import {
  MessageAccess,
  type MessageRecord,
  type MessageStatus,
} from "@h4hkit/skippy-message-access-contract";
import { PunctuationEngine } from "@h4hkit/skippy-punctuation-engine-contract";
import { Manager } from "@h4hkit/service-ifx";
import {
  InvalidName,
  type Welcome,
  WelcomeManager,
  WelcomeUnavailable,
} from "@h4hkit/skippy-welcome-manager-contract";
import { Effect } from "effect";

const unavailable = (cause: { readonly message: string }) =>
  new WelcomeUnavailable({ message: cause.message });

// The manager's contract has its own data types; map from the access contract's.
const toWelcome = (message: MessageRecord): Welcome => ({
  id: message.id,
  name: message.recipient,
  message: message.text,
  status: message.status,
});

/**
 * Welcomes now, or later through `DeliveryJob`. Orchestrates two engines (formatting, then
 * punctuation), a utility and a ResourceAccess, and reaches `DeliveryManager` only by queueing a
 * job.
 */
export const WelcomeManagerLive = Manager.layer(
  WelcomeManager,
  Effect.gen(function* () {
    const formatting = yield* FormattingEngine;
    const punctuation = yield* PunctuationEngine;
    const ids = yield* IdUtility;
    const messages = yield* MessageAccess;
    const deliveries = yield* DeliveryJob.Client;

    const create = Effect.fn("WelcomeManager.create")(function* (
      name: string,
      status: MessageStatus,
    ) {
      const greeting = yield* formatting
        .format(name)
        .pipe(
          Effect.mapError((error) => new InvalidName({ name: error.name, reason: error.reason })),
        );
      const text = yield* punctuation.punctuate(greeting);
      const record: MessageRecord = { id: yield* ids.next(), recipient: name.trim(), text, status };
      yield* messages.store(record).pipe(Effect.mapError(unavailable));
      return record;
    });

    return {
      welcome: Effect.fn("WelcomeManager.welcome")(function* (name: string) {
        return toWelcome(yield* create(name, "delivered"));
      }),
      welcomeLater: Effect.fn("WelcomeManager.welcomeLater")(function* (name: string) {
        const record = yield* create(name, "pending");
        yield* deliveries
          .enqueue({ messageId: record.id }, { id: record.id })
          .pipe(Effect.mapError(unavailable));
        return toWelcome(record);
      }),
      recent: Effect.fn("WelcomeManager.recent")(function* () {
        const recent = yield* messages.listRecent(10).pipe(Effect.mapError(unavailable));
        return recent.map(toWelcome);
      }),
    };
  }),
);
