import {
  AccountManager,
  AccountResult,
  Member,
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
import { deleteCookie, getCookie, setCookie } from "@tanstack/react-start/server";
import { DateTime, Effect, Option, Redacted, Schema } from "effect";
import { encode, failure, type Outcome } from "@/lib/wire";
import { run } from "./runtime";

/**
 * The member using this browser. There is no sign-in yet: the member picks themselves, and the
 * choice is kept in a cookie. Anyone on the household's network can pick anyone; sign-in replaces
 * this when the app leaves the house.
 */
const memberCookie = "skippy-member";
const cookieOptions = {
  path: "/",
  httpOnly: true,
  sameSite: "lax",
  maxAge: 60 * 60 * 24 * 365,
} as const;

/** The members, and the one this browser picked, if it still exists. */
const session = Effect.gen(function* () {
  const members = yield* AccountManager.use((m) => m.queryMembers());
  const id = Number(getCookie(memberCookie));
  const member = members.find((each) => each.id === id);
  return { members, member };
});

/** The picked member's id. Server functions that act for a member need one. */
const memberId = Effect.flatMap(session, ({ member }) =>
  member ? Effect.succeed(member.id) : Effect.die(new Error("No member is picked.")),
);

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

// Members --------------------------------------------------------------------------------------

export const SessionView = Schema.Struct({
  members: Schema.Array(Member),
  member: Schema.optional(Member),
});

export const getSession = createServerFn({ method: "GET" }).handler(() =>
  run(Effect.map(session, (value) => encode(SessionView, value))),
);

export const pickMember = createServerFn({ method: "POST" })
  .validator(input(Schema.Struct({ memberId: Schema.Int })))
  .handler(({ data }) =>
    run(
      Effect.gen(function* () {
        const { members } = yield* session;
        if (!members.some((each) => each.id === data.memberId)) return false;
        setCookie(memberCookie, String(data.memberId), cookieOptions);
        return true;
      }),
    ),
  );

export const addMember = createServerFn({ method: "POST" })
  .validator(input(Schema.Struct({ displayName: Schema.String })))
  .handler(({ data }) =>
    run(
      Effect.gen(function* () {
        const { member } = yield* session;
        const added = yield* AccountManager.use((m) =>
          m.manageMembers(Option.fromUndefinedOr(member?.id), {
            _tag: "add",
            displayName: data.displayName,
          }),
        ).pipe(Effect.result);
        if (added._tag === "Failure") return failure(added.failure) as Outcome<Schema.Json>;
        // A new member on a browser no one picked yet is that browser's member.
        if (!member) setCookie(memberCookie, String(added.success.id), cookieOptions);
        return { ok: true, value: encode(Member, added.success) } as Outcome<Schema.Json>;
      }),
    ),
  );

export const leave = createServerFn({ method: "POST" }).handler(() => {
  deleteCookie(memberCookie, { path: "/" });
  return true;
});

// Accounts -------------------------------------------------------------------------------------

export const AccountsView = Schema.Struct({
  user: UserAccount,
  calendars: Schema.Array(AccountCalendars),
});

export const getAccounts = createServerFn({ method: "GET" }).handler(() =>
  run(
    Effect.gen(function* () {
      const id = yield* memberId;
      const user = yield* AccountManager.use((m) => m.queryAccount(id)).pipe(Effect.orDie);
      const calendars = yield* CalendarManager.use((m) => m.queryCalendars(id));
      return encode(AccountsView, { user, calendars });
    }),
  ),
);

const Provider = Schema.Literals(["google", "apple"]);

export const beginLink = createServerFn({ method: "POST" })
  .validator(input(Schema.Struct({ provider: Provider })))
  .handler(({ data }) =>
    run(
      Effect.flatMap(memberId, (id) =>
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
  .handler(({ data }) =>
    run(
      Effect.flatMap(memberId, (id) =>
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
  .handler(({ data }) =>
    run(
      Effect.flatMap(memberId, (id) =>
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
  .handler(({ data }) =>
    run(
      Effect.flatMap(memberId, (id) =>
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
  .handler(({ data }) =>
    run(
      Effect.flatMap(memberId, (id) =>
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
  .handler(({ data }) =>
    run(
      Effect.flatMap(memberId, (id) =>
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
  .handler(({ data }) =>
    run(
      Effect.flatMap(memberId, (id) =>
        answer(
          AccountCalendars,
          CalendarManager.use((m) => m.manageCalendars(id, { _tag: "configure", ...data })),
        ),
      ),
    ),
  );

export const syncNow = createServerFn({ method: "POST" })
  .validator(input(Schema.Struct({ accountId: Schema.Int })))
  .handler(({ data }) =>
    run(
      Effect.flatMap(memberId, (id) =>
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
  .handler(({ data }) =>
    run(
      Effect.flatMap(memberId, (id) =>
        answer(
          CalendarEvent,
          CalendarManager.use((m) => m.manageEvents(id, data)),
        ),
      ),
    ),
  );
