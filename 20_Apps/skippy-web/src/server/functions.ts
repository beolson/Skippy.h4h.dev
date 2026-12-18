import {
  Account,
  AccountManagerLinks,
  AccountManagerMembers,
  EmailAddress,
  LinkStart,
  LinkUpdate,
  Member,
  MemberEdit,
  NewMember,
  RemovedEvents,
  UserAccount,
} from "@h4hkit/skippy-account-manager-contract";
import {
  AccountCalendars,
  CalendarEvent,
  CalendarManagerCalendars,
  CalendarManagerEvents,
  DateRange,
  EventDraft,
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
export const memberIdOf = (context: { readonly viewer: Viewer }) =>
  Effect.sync(() => signedIn(context).id);

/** Runs a manager call, encoding its value for the browser and its declared failures as an Outcome. */
export const answer = <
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

export const input =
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

/** Decodes a server function's JSON input with the schema the browser encoded it with. */
export const json =
  <S extends Schema.Top>(schema: S) =>
  (value: Schema.Json): S["Type"] =>
    Schema.decodeUnknownSync(Schema.toCodecJson(schema as never))(value) as S["Type"];

// Every change to the household needs a manager: AccountManagerMembers checks.

export const AddMemberInput = Schema.Struct({ member: NewMember });

export const addMember = createServerFn({ method: "POST" })
  .validator(json(AddMemberInput))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (id) =>
        answer(
          Member,
          AccountManagerMembers.use((m) => m.add(id, data.member)),
        ),
      ),
    ),
  );

export const UpdateMemberInput = Schema.Struct({ memberId: Schema.Int, edit: MemberEdit });

export const updateMember = createServerFn({ method: "POST" })
  .validator(json(UpdateMemberInput))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (id) =>
        answer(
          Member,
          AccountManagerMembers.use((m) => m.update(id, data.memberId, data.edit)),
        ),
      ),
    ),
  );

export const InviteMemberInput = Schema.Struct({ memberId: Schema.Int, email: EmailAddress });

/** Invites a member to sign in, or sends the invitation again. */
export const inviteMember = createServerFn({ method: "POST" })
  .validator(json(InviteMemberInput))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (id) =>
        answer(
          Member,
          AccountManagerMembers.use((m) => m.invite(id, data.memberId, data.email)),
        ),
      ),
    ),
  );

export const RemoveMemberInput = Schema.Struct({ memberId: Schema.Int, events: RemovedEvents });

export const removeMember = createServerFn({ method: "POST" })
  .validator(json(RemoveMemberInput))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (id) =>
        answer(
          Member,
          AccountManagerMembers.use((m) => m.remove(id, data.memberId, data.events)),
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
      const user = yield* AccountManagerLinks.use((m) => m.get(id)).pipe(Effect.orDie);
      const calendars = yield* CalendarManagerCalendars.use((m) => m.list(id));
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
          LinkStart,
          AccountManagerLinks.use((m) => m.begin(id, data.provider)),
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
          LinkUpdate,
          AccountManagerLinks.use((m) => m.update(id, data.accountId)),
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
          Schema.Void,
          AccountManagerLinks.use((m) => m.unlink(id, data.accountId)),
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
          Account,
          AccountManagerLinks.use((m) =>
            m.complete(id, {
              _tag: "password",
              appleId: data.appleId.trim(),
              // Apple shows it as xxxx-xxxx-xxxx-xxxx; people paste it with spaces too.
              appPassword: Redacted.make(data.appPassword.replace(/\s/g, "")),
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
              Account,
              AccountManagerLinks.use((m) =>
                m.complete(id, { _tag: "oauth", state: data.state!, code: data.code! }),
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
          CalendarManagerCalendars.use((m) => m.discover(id, data.accountId)),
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
          CalendarManagerCalendars.use((m) =>
            m.configure(id, data.accountId, data.calendarIds, data.settings),
          ),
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
          CalendarManagerCalendars.use((m) => m.sync(id, data.accountId)),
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
        const events = yield* CalendarManagerEvents.use((m) =>
          m.list(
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
        const [event] = yield* CalendarManagerEvents.use((m) =>
          m.list(new EventQuery({ ids: [data.id], deleted: true, history: true })),
        );
        return event ? encode(CalendarEvent, event) : null;
      }),
    ),
  );

/** An event change's input, as the browser encodes it and the server decodes it. */
export const CreateEventInput = Schema.Struct({ draft: EventDraft });
export const UpdateEventInput = Schema.Struct({ eventId: Schema.Int, draft: EventDraft });
export const EventIdInput = Schema.Struct({ eventId: Schema.Int });
export const AssignEventInput = Schema.Struct({
  eventId: Schema.Int,
  memberIds: Schema.Array(Schema.Int),
});

export const createEvent = createServerFn({ method: "POST" })
  .validator(json(CreateEventInput))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (id) =>
        answer(
          CalendarEvent,
          CalendarManagerEvents.use((m) => m.create(id, data.draft)),
        ),
      ),
    ),
  );

export const updateEvent = createServerFn({ method: "POST" })
  .validator(json(UpdateEventInput))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (id) =>
        answer(
          CalendarEvent,
          CalendarManagerEvents.use((m) => m.update(id, data.eventId, data.draft)),
        ),
      ),
    ),
  );

export const deleteEvent = createServerFn({ method: "POST" })
  .validator(json(EventIdInput))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (id) =>
        answer(
          CalendarEvent,
          CalendarManagerEvents.use((m) => m.delete(id, data.eventId)),
        ),
      ),
    ),
  );

export const restoreEvent = createServerFn({ method: "POST" })
  .validator(json(EventIdInput))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (id) =>
        answer(
          CalendarEvent,
          CalendarManagerEvents.use((m) => m.restore(id, data.eventId)),
        ),
      ),
    ),
  );

/** Who an event is for: any event, synced or made here. */
export const assignEvent = createServerFn({ method: "POST" })
  .validator(json(AssignEventInput))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (id) =>
        answer(
          CalendarEvent,
          CalendarManagerEvents.use((m) => m.assign(id, data.eventId, data.memberIds)),
        ),
      ),
    ),
  );
