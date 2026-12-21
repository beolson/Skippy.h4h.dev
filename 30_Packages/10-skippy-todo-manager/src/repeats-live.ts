import { Manager } from "@h4hkit/service-ifx";
import { TodoAccessTodos } from "@h4hkit/skippy-todo-access-contract";
import {
  RepeatsAdvanced,
  RepeatsFailed,
  TodoManagerRepeats,
} from "@h4hkit/skippy-todo-manager-contract";
import { Effect } from "effect";
import { HouseholdTimeZone, todayIn } from "./shared";

/**
 * Run by the worker's timer: creates each recurring occurrence due to appear by the household's
 * today, and records the ones they replace as missed (FR-27–31). Safe to run again.
 */
export const TodoManagerRepeatsLive = Manager.layer(
  TodoManagerRepeats,
  Effect.gen(function* () {
    const todos = yield* TodoAccessTodos;
    const today = todayIn(yield* HouseholdTimeZone);
    return {
      advance: Effect.fn("TodoManagerRepeats.advance")(function* () {
        const result = yield* todos
          .advance(yield* today)
          .pipe(
            Effect.mapError(
              (cause) =>
                new RepeatsFailed({ message: "The repeating todos weren't advanced.", cause }),
            ),
          );
        return new RepeatsAdvanced({ created: result.created, missed: result.missed });
      }),
    };
  }),
);
