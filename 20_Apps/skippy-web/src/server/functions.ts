import {
  AccountManager,
  AccountResult,
  Member,
  MemberCommand,
  UserAccount,
} from "@h4hkit/skippy-account-manager-contract";
import {
  AccountCalendars,
  CalendarEvent,
  CalendarManager,
  DateRange,
  EventCommand,
  EventQuery,
  SyncSettings,
} from "@h4hkit/skippy-calendar-manager-contract";
import { createServerFn } from "@tanstack/react-start";
import { DateTime, Effect, Redacted, Schema } from "effect";
import { encode, failure, type Outcome } from "@/lib/wire";
import { signInOptions } from "./auth";
import { signedIn, type Viewer } from "./middleware";
import { run } from "./runtime";

/** The signed-in member's id. requireSignIn (start.ts) has checked there is one. */
const memberIdOf = (context: { readonly viewer: Viewer }) =>
  Effect.sync(() => signedIn(context).id);

/** Runs a manager call, encoding its value for the browser and its declared failures as an Outcome. */
const answer = <
  S extends Schema.Top,
  E extends { readonly _tag: string; readonly message?: string },
  R,
>(
  schema: S,
  effect: Effect.Effect<S["Type"], E, R>,
) =>
  effect.pipe(
    Effect.match({
      onSuccess: (value): Outcome<Schema.Json> => ({ ok: true, value: encode(schema, value) }),
      onFailure: (error): Outcome<Schema.Json> => failure(error as never),
    }),
  );

const input =
  <S extends Schema.Top>(schema: S) =>
  (value: S["Encoded"]): S["Type"] =>
    Schema.decodeUnknownSync(schema as never)(value) as S["Type"];

// Session and household -----------------------------------------------------------------------

export const SessionView = Schema.Struct({
  members: Schema.Array(Member),
  member: Schema.optional(Member),
});

/** Public: who is signed in, if anyone, and the household's members (only when signed in). */
export const getSession = createServerFn({ method: "GET" }).handler(({ context }) =>
  encode(SessionView, {
    members: context.viewer.members,
    ...(context.viewer.member ? { member: context.viewer.member } : {}),
  }),
);

/** Public: how the sign-in page may sign someone in. */
export const getSignInOptions = createServerFn({ method: "GET" }).handler(() => signInOptions());

/** Every change to the household: add, update, invite, remove. Managers only (AccountManager checks). */
export const manageMembers = createServerFn({ method: "POST" })
  .validator((value: Schema.Json) =>
    Schema.decodeUnknownSync(Schema.toCodecJson(MemberCommand))(value),
  )
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (id) =>
        answer(
          Member,
          AccountManager.use((m) => m.manageMembers(id, data)),
        ),
      ),
    ),
  );

// Accounts -------------------------------------------------------------------------------------

export const AccountsView = Schema.Struct({
  user: UserAccount,
  calendars: Schema.Array(AccountCalendars),
});

export const getAccounts = createServerFn({ method: "GET" }).handler(({ context }) =>
  run(
    Effect.gen(function* () {
      const id = yield* memberIdOf(context);
      const user = yield* AccountManager.use((m) => m.queryAccount(id)).pipe(Effect.orDie);
      const calendars = yield* CalendarManager.use((m) => m.queryCalendars(id));
      return encode(AccountsView, { user, calendars });
    }),
  ),
);

const Provider = Schema.Literals(["google", "apple"]);

export const beginLink = createServerFn({ method: "POST" })
  .validator(input(Schema.Struct({ provider: Provider })))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (id) =>
        answer(
          AccountResult,
          AccountManager.use((m) =>
            m.manageAccount(id, { _tag: "beginLink", provider: data.provider }),
          ),
        ),
      ),
    ),
  );

export const updateLink = createServerFn({ method: "POST" })
  .validator(input(Schema.Struct({ accountId: Schema.Int })))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (id) =>
        answer(
          AccountResult,
          AccountManager.use((m) =>
            m.manageAccount(id, { _tag: "updateLink", accountId: data.accountId }),
          ),
        ),
      ),
    ),
  );

export const unlink = createServerFn({ method: "POST" })
  .validator(input(Schema.Struct({ accountId: Schema.Int })))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (id) =>
        answer(
          AccountResult,
          AccountManager.use((m) =>
            m.manageAccount(id, { _tag: "unlink", accountId: data.accountId }),
          ),
        ),
      ),
    ),
  );

/** Apple: the Apple ID and an app-specific password, which is never shown again. */
export const linkApple = createServerFn({ method: "POST" })
  .validator(input(Schema.Struct({ appleId: Schema.String, appPassword: Schema.String })))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (id) =>
        answer(
          AccountResult,
          AccountManager.use((m) =>
            m.manageAccount(id, {
              _tag: "completeLink",
              proof: {
                _tag: "password",
                appleId: data.appleId.trim(),
                // Apple shows it as xxxx-xxxx-xxxx-xxxx; people paste it with spaces too.
                appPassword: Redacted.make(data.appPassword.replace(/\s/g, "")),
              },
            }),
          ),
        ),
      ),
    ),
  );

/** Google's redirect back: the code and state, or the error when consent was refused. */
export const linkGoogle = createServerFn({ method: "POST" })
  .validator(
    input(
      Schema.Struct({
        code: Schema.optional(Schema.String),
        state: Schema.optional(Schema.String),
        error: Schema.optional(Schema.String),
      }),
    ),
  )
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (id) =>
        data.error !== undefined || data.code === undefined || data.state === undefined
          ? Effect.succeed<Outcome<Schema.Json>>({
              ok: false,
              tag: "LinkRejected",
              reason: "consent-denied",
              message: "Google wasn't linked: access wasn't allowed.",
            })
          : answer(
              AccountResult,
              AccountManager.use((m) =>
                m.manageAccount(id, {
                  _tag: "completeLink",
                  proof: { _tag: "oauth", state: data.state!, code: data.code! },
                }),
              ),
            ),
      ),
    ),
  );

// Calendars ------------------------------------------------------------------------------------

export const discover = createServerFn({ method: "POST" })
  .validator(input(Schema.Struct({ accountId: Schema.Int })))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (id) =>
        answer(
          AccountCalendars,
          CalendarManager.use((m) =>
            m.manageCalendars(id, { _tag: "discover", accountId: data.accountId }),
          ),
        ),
      ),
    ),
  );

export const configure = createServerFn({ method: "POST" })
  .validator(
    input(
      Schema.Struct({
        accountId: Schema.Int,
        calendarIds: Schema.Array(Schema.Int),
        settings: SyncSettings,
      }),
    ),
  )
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (id) =>
        answer(
          AccountCalendars,
          CalendarManager.use((m) => m.manageCalendars(id, { _tag: "configure", ...data })),
        ),
      ),
    ),
  );

export const syncNow = createServerFn({ method: "POST" })
  .validator(input(Schema.Struct({ accountId: Schema.Int })))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (id) =>
        answer(
          AccountCalendars,
          CalendarManager.use((m) =>
            m.manageCalendars(id, { _tag: "sync", accountId: data.accountId }),
          ),
        ),
      ),
    ),
  );

// Events ---------------------------------------------------------------------------------------

export const EventsView = Schema.Array(CalendarEvent);

export const getEvents = createServerFn({ method: "GET" })
  .validator(
    input(
      Schema.Struct({
        from: Schema.String,
        to: Schema.String,
        memberIds: Schema.optional(Schema.Array(Schema.Int)),
        deleted: Schema.optional(Schema.Boolean),
      }),
    ),
  )
  .handler(({ data }) =>
    run(
      Effect.gen(function* () {
        const range = new DateRange({
          from: DateTime.makeUnsafe(data.from),
          to: DateTime.makeUnsafe(data.to),
        });
        const events = yield* CalendarManager.use((m) =>
          m.queryEvents(
            new EventQuery({
              range,
              ...(data.memberIds && data.memberIds.length > 0 ? { memberIds: data.memberIds } : {}),
              ...(data.deleted ? { deleted: true } : {}),
            }),
          ),
        );
        return encode(EventsView, events);
      }),
    ),
  );

export const getEvent = createServerFn({ method: "GET" })
  .validator(input(Schema.Struct({ id: Schema.Int })))
  .handler(({ data }) =>
    run(
      Effect.gen(function* () {
        const [event] = yield* CalendarManager.use((m) =>
          m.queryEvents(new EventQuery({ ids: [data.id], deleted: true, history: true })),
        );
        return event ? encode(CalendarEvent, event) : null;
      }),
    ),
  );

/** Every change to an event: create, update, delete, restore, assign. */
export const manageEvent = createServerFn({ method: "POST" })
  .validator((value: Schema.Json) =>
    Schema.decodeUnknownSync(Schema.toCodecJson(EventCommand))(value),
  )
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (id) =>
        answer(
          CalendarEvent,
          CalendarManager.use((m) => m.manageEvents(id, data)),
        ),
      ),
    ),
  );
