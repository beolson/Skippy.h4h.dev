import { KitchenAccessGroceries } from "@h4hkit/skippy-kitchen-access-contract";
import {
  KitchenManagerStores,
  Store,
  StoreNotFound,
  StoreRejected,
} from "@h4hkit/skippy-kitchen-manager-contract";
import { UserAccessMembers } from "@h4hkit/skippy-user-access-contract";
import { Manager } from "@h4hkit/service-ifx";
import { Effect, Option } from "effect";
import { actorOf, isManager, tidy } from "./shared";

const forbidden = () =>
  new StoreRejected({
    reason: "forbidden",
    message: "Only a household manager can change the stores.",
  });
const notFound = (id: number) => new StoreNotFound({ id, message: "That store no longer exists." });
const duplicate = (name: string) =>
  new StoreRejected({ reason: "duplicate", message: `There is already a store called ${name}.` });

/** The stores, which only managers change (FR-14). */
export const KitchenManagerStoresLive = Manager.layer(
  KitchenManagerStores,
  Effect.gen(function* () {
    const groceries = yield* KitchenAccessGroceries;
    const members = yield* UserAccessMembers;

    const asManager = (actorId: number) =>
      Effect.flatMap(actorOf(members, actorId), (actor) =>
        isManager(actor) ? Effect.void : Effect.fail(forbidden()),
      );
    const named = (name: string) => {
      const tidied = tidy(name);
      return tidied
        ? Effect.succeed(tidied)
        : Effect.fail(new StoreRejected({ reason: "invalid", message: "A store needs a name." }));
    };

    return {
      list: Effect.fn("KitchenManagerStores.list")(function* () {
        const stores = yield* groceries.stores().pipe(Effect.orDie);
        return stores.map((store) => new Store({ id: store.id, name: store.name }));
      }),

      add: Effect.fn("KitchenManagerStores.add")(function* (actorId: number, name: string) {
        yield* asManager(actorId);
        const tidied = yield* named(name);
        const store = yield* groceries.addStore(actorId, tidied).pipe(
          Effect.catchTag("DuplicateName", () => Effect.fail(duplicate(tidied))),
          Effect.catchTag("KitchenAccessError", (error) => Effect.die(error)),
        );
        return new Store({ id: store.id, name: store.name });
      }),

      rename: Effect.fn("KitchenManagerStores.rename")(function* (
        actorId: number,
        storeId: number,
        name: string,
      ) {
        yield* asManager(actorId);
        const tidied = yield* named(name);
        const store = yield* groceries.renameStore(actorId, storeId, tidied).pipe(
          Effect.catchTag("DuplicateName", () => Effect.fail(duplicate(tidied))),
          Effect.catchTag("KitchenAccessError", (error) => Effect.die(error)),
        );
        if (Option.isNone(store)) return yield* notFound(storeId);
        return new Store({ id: store.value.id, name: store.value.name });
      }),

      remove: Effect.fn("KitchenManagerStores.remove")(function* (
        actorId: number,
        storeId: number,
      ) {
        yield* asManager(actorId);
        const removed = yield* groceries.removeStore(actorId, storeId).pipe(Effect.orDie);
        if (!removed) return yield* notFound(storeId);
      }),
    };
  }),
);
