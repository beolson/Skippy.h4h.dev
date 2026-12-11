import { MessageAccess, type MessageRecord } from "@h4hkit/skippy-message-access-contract";
import { ResourceAccess } from "@h4hkit/skippy-service-ifx";
import { Effect, Ref } from "effect";

/** `MessageAccess` in process memory. Messages are lost when the process stops. */
export const MessageAccessMemory = ResourceAccess.layer(
  MessageAccess,
  Effect.map(Ref.make<ReadonlyArray<MessageRecord>>([]), (store) => ({
    migrate: () => Effect.void,
    store: (message: MessageRecord) =>
      Ref.update(store, (all) => [message, ...all.filter((m) => m.id !== message.id)]),
    markDelivered: (id: string) =>
      Ref.update(store, (all) =>
        all.map((m) => (m.id === id ? { ...m, status: "delivered" as const } : m)),
      ),
    listRecent: (limit: number) => Effect.map(Ref.get(store), (all) => all.slice(0, limit)),
  })),
);
