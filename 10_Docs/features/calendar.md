# Shared household calendar

The household has one shared calendar. It combines events pulled one way from members' Google and
iCloud calendars with events created in the app, each tagged to the members it is for. Synced events
are read-only; every change to any event is kept as a new version, which is its history.

Signing in and managing the household's members are a separate feature: see
[sign-in.md](sign-in.md).

## What members can do

**Accounts page** (`/accounts`, [routes/accounts/index.tsx](../../20_Apps/skippy-web/src/routes/accounts/index.tsx))

- **Link Google Calendar**: goes to Google's consent page (read-only calendar access, plus `openid`
  and `email` to learn the account's address), then back to `/accounts/google/callback`.
- **Link iCloud Calendar**: a form for the Apple ID and an app-specific password, with a link to
  Apple's instructions. iCloud checks the login before it is saved; the password is never shown
  again.
- One Google and one iCloud account per member. Each account shows its status (**Connected**,
  **Needs reconnecting**, **Being removed**), its last error, and its last and next sync times.
- **Reconnect** appears on an account that needs reconnecting. It starts the Google consent or the
  iCloud password form again. Connecting updates the same account, so its calendars, schedule and
  events carry on.
- After each sync the card says what it did: "Last synced 10:32: 40 events fetched, 3 added or
  changed, 1 removed". Fetched counts what the provider sent back, which is only the changes except
  on a full pull.
- When the last sync failed, the card says so, with the reason (such as the provider's refusal) and
  when Skippy tries again. It stays until a later sync finishes; events from the last good sync stay
  meanwhile.
- **Find calendars** / **Refresh calendars** lists the account's calendars; the member ticks which
  ones the household sees. Calendars gone from the provider show as "no longer there".
- Sync settings per account: every 5–1440 minutes (default 15), 0–365 days back (default 30),
  1–365 days ahead (default 183). **Save** stores them; the first save syncs at once.
- **Sync now** queues an immediate sync.
- **Approve it** appears when a connected account's grant misses a feature the app now requires
  (Google only; see [Scopes and features](#scopes-and-features)).
- **Unlink** removes the account and all its events from the calendar.

**Calendar page** (`/`, [routes/index.tsx](../../20_Apps/skippy-web/src/routes/index.tsx))

- A week view (previous, this, next week). Each event shows its time, title, provider (Google or
  iCloud) and tagged members, with their colours on its edge.
- Filter by member ("Everyone" or any set of members); **Show deleted** includes deleted events,
  struck through.
- **New event**, or click a day: title, all-day or start and end, location, notes, and the members
  it is for ([event-editor.tsx](../../20_Apps/skippy-web/src/components/event-editor.tsx)).
- Any member can edit, delete and restore any event created in the app.
- On a synced event only the tagged members can change ("Change it there"). Its owner (the member
  whose account it came from) always stays tagged; added tags survive later syncs.
- Every event shows its **History**: each version, who made it (or "a sync") and when, and which
  fields and members changed, before and after.

## How it works

### Services

| Service            | Kind                               | Package                                                                                                                                                                                                                                                      | What it does                                                                                                                                                                                                                                                                                                                                              | Operations                                                                                                                                                                                                                                       |
| ------------------ | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| AccountManager     | Manager (web)                      | [10-skippy-account-manager](../../30_Packages/10-skippy-account-manager)                                                                                                                                                                                     | Connects, reconnects and unlinks a member's accounts. Never touches calendars. (Also signs in and manages members: [sign-in.md](sign-in.md).)                                                                                                                                                                                                             | `links`: `get`, `begin`, `complete`, `update`, `unlink`                                                                                                                                                                                          |
| CalendarManager    | Manager (web)                      | [10-skippy-calendar-manager](../../30_Packages/10-skippy-calendar-manager)                                                                                                                                                                                   | Which calendars each account syncs, sync settings, Sync now, and the events. Never connects or syncs.                                                                                                                                                                                                                                                     | `calendars`: `list`, `discover`, `configure`, `sync`; `events`: `list`, `create`, `update`, `delete`, `restore`, `assign`                                                                                                                        |
| IntegrationManager | Manager (worker), durable workflow | [10-skippy-integration-manager](../../30_Packages/10-skippy-integration-manager)                                                                                                                                                                             | All syncing, and removing an unlinked account's or removed member's data.                                                                                                                                                                                                                                                                                 | `sync`: `sweep`, `sync`; `cleanup`: `removeAccount`, `removeMember`                                                                                                                                                                              |
| UserAccess         | ResourceAccess module              | [30-skippy-user-access-postgres](../../30_Packages/30-skippy-user-access-postgres)                                                                                                                                                                           | Members and accounts, as three services sharing the `user` schema. `credentials` is the only holder of credentials: it makes the connections (Google OAuth, iCloud login check), encrypts credentials and maps features to scopes. `accounts` never reads a credential.                                                                                   | `credentials`: `authorize`, `connect`, `open`, `disconnect`; `accounts`: `list`, `get`, `recordFailure`, `remove`; `members`: see [sign-in.md](sign-in.md)                                                                                       |
| CalendarAccess     | ResourceAccess module              | [contract](../../30_Packages/30-skippy-calendar-access-contract), [postgres](../../30_Packages/30-skippy-calendar-access-postgres), [google](../../30_Packages/30-skippy-calendar-access-google), [apple](../../30_Packages/30-skippy-calendar-access-apple) | Reads providers' calendars and keeps the shared calendar in Postgres, as three services sharing the `calendar` schema. `provider` is one subclass per provider of a base class that owns landing and the digest rules; each implements three hooks. `schedule` and `events` are Postgres implementations that share the events' versions through a store. | `provider`: `discover`, `ingest`, `digest`; `schedule`: `calendars`, `configure`, `claimDue`, `recordSync`, `recordSyncFailure`, `removeAccount`, `removeMember`, `migrate`; `events`: `list`, `create`, `update`, `delete`, `restore`, `assign` |

The provider hooks ([hooks.ts](../../30_Packages/30-skippy-calendar-access-postgres/src/hooks.ts)) are
`listCalendars`, `fetchChanges` and `parse`:

- **Google** ([google-api.ts](../../30_Packages/30-skippy-calendar-access-google/src/google-api.ts)):
  Calendar REST API; `calendarList`; `events.list` with `singleEvents=true` (Google expands
  recurrences) and sync tokens; 30 s timeout, retries on 5xx and 429 with backoff.
- **iCloud** ([caldav.ts](../../30_Packages/30-skippy-calendar-access-apple/src/caldav.ts),
  [icalendar.ts](../../30_Packages/30-skippy-calendar-access-apple/src/icalendar.ts)): CalDAV via
  `tsdav` and `ical.js`; calendar-query and multiget with `expand`, sync-collection reports. When the
  server doesn't expand a recurring event, it is expanded locally (at most 2,000 occurrences).

The web app and the worker each pick the provider per account with
`Strategy.layer(CalendarAccessProvider, { google, apple })`, with no default: the schedule and the
events are the same for every provider, so they are services of their own
(`CalendarAccessSchedulePostgres`, `CalendarAccessEventsPostgres`).

### Jobs and workflows

| What                                                                                                                             | Trigger                                                                                                  | Steps                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sweep ([worker.ts](../../20_Apps/skippy-worker/src/worker.ts))                                                                   | Every minute in the worker                                                                               | `claimDue` takes up to 100 schedules with `next_sync_at <= now` and moves each forward by its interval in the same statement (`FOR UPDATE SKIP LOCKED`); starts a `sync` for each, without waiting.                                                                                                                                                                     |
| `sync` workflow ([integration-manager-live.ts](../../30_Packages/10-skippy-integration-manager/src/integration-manager-live.ts)) | The sweep, or the `sync-account` job                                                                     | Durable, one execution per `<accountId>/<dueAt>`. Activities: **open** (not connected: stop), **ingest** (revoked credential: mark the account failed, stop), **digest**, **record** (`last_synced_at` and the counts). A failure after **open** runs **record-failure** (`last_failed_at`, `last_failure`), then the sync fails. A restarted sync resumes at its step. |
| `sync-account` job                                                                                                               | Queued by CalendarManager for Sync now and the first configure; by AccountManager after `links.complete` | Runs `sync` with `dueAt` = the request time, and waits for it.                                                                                                                                                                                                                                                                                                          |
| `remove-account` job                                                                                                             | Queued by AccountManager on unlink, after the credential is wiped                                        | Deletes the account's calendars, events (every version), landing data and schedule, then the account.                                                                                                                                                                                                                                                                   |
| `remove-member` job                                                                                                              | Queued when a manager removes a member and chooses to remove their events                                | `remove-account`'s work for each of the member's accounts, then removes their tags (see [Removing](#removing-accounts-and-members)).                                                                                                                                                                                                                                    |

Syncs of one account never overlap: ingest and digest take a Postgres advisory lock on the account
id.

### The sync pipeline

**Ingest** writes the provider's raw changes into a landing batch, and changes nothing else.

- The window is start of today (UTC) minus look-back to start of today plus look-ahead.
- Each selected calendar is fetched from its cursor (Google sync token, CalDAV sync token), kept per
  calendar in the previous batch.
- It is a **full pull** when there is no earlier batch, a calendar has no cursor, the provider
  rejects a cursor (then all calendars are pulled again), or the window differs from the last
  batch's. Because the window moves with the date, the first sync of each UTC day is a full pull.
- Each change is stored as the provider sent it (Google's event JSON, the iCalendar text of one
  occurrence). A retried ingest replaces its own batch (`sync_id` is the workflow's id).

**Digest** applies one batch to the shared calendar, in one transaction
([provider-base.ts](../../30_Packages/30-skippy-calendar-access-postgres/src/provider-base.ts)):

- Each row is parsed by the provider's `parse` hook into a provider-neutral event, and marked
  `applied` or `skipped` with a reason.
- **Skipped, and its event removed:** cancelled events; events the account's own login declined;
  events entirely outside the window.
- **Skipped, nothing changes:** rows that can't be parsed (the reason is kept).
- **Recurrence:** every occurrence is its own event. Google gives one id per occurrence; iCloud's id
  is the resource href plus `#` and the occurrence's RECURRENCE-ID. A removal of an href removes all
  its occurrences except those upserted in the same batch, so changed and deleted single occurrences
  are respected.
- **Times:** stored in UTC; all-day events start and end at midnight UTC on their dates, end
  exclusive. A missing title becomes "(No title)".
- **Upsert** by (account, calendar, provider event id). The owner is tagged; tags added in the app
  are kept. A version is appended only if a field or tag actually changed.
- **Deletions:** events removed upstream, or, on a full pull, missing from the batch, get a deleted
  version. One that reappears gets a new live version.
- The batch is marked digested (digesting it again does nothing). Digested batches older than 7 days
  are deleted.

### Event versioning

`calendar.calendar_events` is append-only: one row per version. Version 1 is the root, whose `id` is
the event's id (reserved with `nextval`, then inserted as both `id` and `root_event_id`). Each later
version has `version + 1`, the same `root_event_id`, and `previous_id` pointing at the version before
it. `previous_id` is unique and constrained to the same event, so two edits from the same version
can't both land: the loser is retried from the new latest (up to 3 times).

- An event's current state is its latest version (`DISTINCT ON (root_event_id) … ORDER BY version
  DESC`); queries filter the latest versions, never older ones.
- Each version carries its tags in `event_members`. `created_*` is the event's creation;
  `updated_*` is this version's, with `updated_by` empty when a sync made it.
- History is computed by comparing consecutive versions; there is no separate log. Delete and
  restore are versions too, so deleted events stay recoverable.
- Synced events are read-only (`EventReadOnly`); only `assign` changes them in the app.

### Removing accounts and members

- **Unlink**: at once, UserAccessCredentials revokes the Google token (best effort), wipes the credential and
  scopes, and sets the account `removing`, so any sync stops. The `remove-account` job then deletes
  the account's data outright, history included.
- **Deselecting or losing a calendar**: its events get deleted versions.
- **Removing a member** (on the household page): their accounts are disconnected and credentials
  wiped. With **keep**, their events stay as they are. With **remove**, `remove-member` deletes
  their accounts' data, then takes their tag off every live event; an app-created event left with no
  one is deleted (recoverably).

### Scopes and features

The app asks for **features**, never provider scopes. `REQUIRED_FEATURES` (default `calendar.read`)
says what every connection must allow. UserAccessCredentials alone maps features to scopes
([scopes.ts](../../30_Packages/30-skippy-user-access-postgres/src/scopes.ts)): Google
`calendar.read` is `calendar.readonly` (or `calendar`), `calendar.write` is `calendar.events`; an
Apple app-specific password is one scope, `caldav`, covering every feature. `user.account_scopes`
keeps the scopes each grant reported; each account shows the features they cover and the required
ones `missing`. For a Google account missing some, **Approve it** (`updateLink`) asks for only those,
with `include_granted_scopes` and the account as login hint. Only `calendar.read` is used today.

### Credentials

Google refresh tokens and Apple app-specific passwords are encrypted with AES-256-GCM
([crypto.ts](../../30_Packages/30-skippy-user-access-postgres/src/crypto.ts)), with a key derived by
HKDF-SHA256 from `CREDENTIALS_KEY`. The ciphertext is `v1.<key id>.<iv>.<tag>.<data>`, so it names
its key. The Google OAuth state (member, features, 10-minute expiry) is encrypted the same way, so it
can't be forged. Only `UserAccessCredentials.open` decrypts, and the sync workflow never stores the credential
in its state.

## Data

Migrations live beside each schema; UserAccessMembers migrates before CalendarAccessSchedule, because `calendar.*`
refers to `user.*` and never the reverse ([persistence.md](../persistence.md)).

**`user`** ([schema.ts](../../30_Packages/30-skippy-user-access-postgres/src/schema.ts))

| Table            | Purpose                                                                                                                                                     |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `providers`      | Lookup seeded with `local` (1), `google` (2), `apple` (3); used by accounts and events.                                                                     |
| `members`        | The household's members (see [sign-in.md](sign-in.md)); events, tags and audit columns refer to them.                                                       |
| `accounts`       | A member's linked account: provider, label (Google email or Apple ID), encrypted secret, status, last error. Unique per member and provider; never `local`. |
| `account_scopes` | The scopes each account's grant covers, with when each was granted.                                                                                         |

**`calendar`** ([schema.ts](../../30_Packages/30-skippy-calendar-access-postgres/src/schema.ts))

| Table             | Purpose                                                                                                                                                                                                                                               |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `calendars`       | An account's calendars as last discovered, with `selected` and `gone`. Unique per account and provider calendar id.                                                                                                                                   |
| `sync_schedules`  | One row per configured account: interval, look-back, look-ahead, `next_sync_at`, `last_synced_at`; the last finished sync's counts (`last_landed`, `last_upserted`, `last_removed`); and `last_failed_at`, `last_failure` while the last sync failed. |
| `calendar_events` | Every version of every event (see [Event versioning](#event-versioning)). Synced versions carry account, calendar and provider event id.                                                                                                              |
| `event_members`   | The members each version is tagged to, with origin `owner` (the synced event's member) or `assigned`.                                                                                                                                                 |
| `landing_batches` | One ingest per sync: account, member, login, window, cursors, full or not, `ingested`/`digested`.                                                                                                                                                     |
| `landing_events`  | The raw changes of a batch (`upserted`/`removed`, payload), and the digest's outcome and reason.                                                                                                                                                      |

Every table with an identity key has audit columns (`created_at/by`, `updated_at/by`, the `…_by`
columns referring to `user.members`); the landing tables' `…_by` stay empty, since a sync writes
them. The job queue and the workflow engine keep their own tables.

## Configuration and setup

- [SystemSetup.md](../../SystemSetup.md) has everything: the
  [credentials key](../../SystemSetup.md#credentials-key), the
  [Google OAuth client](../../SystemSetup.md#google-calendar), members'
  [iCloud app-specific passwords](../../SystemSetup.md#icloud-calendar), and the
  [environment variables](../../SystemSetup.md#running-the-apps-without-the-apphost) (`CREDENTIALS_KEY`,
  `CREDENTIALS_KEY_ID`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`,
  `REQUIRED_FEATURES`).
- Without the Google settings, Skippy runs, but linking Google fails with "Google isn't configured".
  iCloud needs nothing system-wide.
- `skippy startup` migrates the tables; the worker runs the sweep, the jobs and the sync workflow.

## Not supported

Deliberately out of scope:

- Writing back to Google or iCloud (two-way sync); app-created events stay in the app.
- Providers other than Google and iCloud; more than one household, or one calendar per household.
- More than one Google or more than one iCloud account per member.

From the requirements, not built:

- **Privacy rules** (per-member conditions with show, busy or hide actions): every selected calendar's
  events come in with full details. Choosing calendars is the only filter.
- **Duplicate merging**: an event on several members' calendars (or on two calendars of one account)
  shows once per copy.
- Built differently: the requirements had every calendar of an account pulled; members choose
  calendars instead.
- Reminders or notifications; day, month or agenda views (only a week view).
- Telling other members about a member's failing sync.

## Known gaps

- **Declined invitations on iCloud** are recognised only when the attendee address (or its `EMAIL`
  parameter) is the Apple ID itself; one sent to another address of the member's still shows. Google
  also uses the attendee's `self` flag, so aliases work there.
- A sync that fails before it opens the account (the account can't be read) is only logged.
- Discovering calendars with a revoked credential reports it, but doesn't mark the account failed.
- Failed accounts, and those of removed members who kept their events (`disconnected`), are still
  claimed by the sweep every interval and stop at once; a `disconnected` account is never cleaned
  up.
- Unlinking hard-deletes the account's events, including tags added in the app and their history.
- Key rotation: ciphertexts name their key and the cipher accepts older keys, but only one key can
  be configured, so changing `CREDENTIALS_KEY` means every member links again.
- Times without a zone (floating) in iCloud events are read as UTC.

## Why it works this way

- **Few, deep services.** Three managers split by who calls them and what changes: AccountManager
  only connects accounts, CalendarManager configures calendars and manages events, IntegrationManager
  syncs, in the worker only. Most logic sits in the two ResourceAccess services.
- **Provider differences are a strategy at the ResourceAccess layer**, not more services: one
  CalendarAccessProvider contract, a base class with everything the providers share, and one small
  package per provider implementing three hooks. Adding a provider is a new package.
- **The calendar access is a module of three services** split by what varies: only the provider's
  side differs by provider, so the schedule and the events are services of their own, and no
  caller picks a provider to read them. They share one schema, and code through a store, not by
  being one class.
- **Credentials stay in UserAccessCredentials**, the one service that obtains, encrypts and
  decrypts them, and the only one that reads `CREDENTIALS_KEY`; the rest of the system asks for
  features, not scopes. The map shows which services can reach a secret: those that call it.
- **Landing tables** separate fetching from applying: the raw payloads are kept for a week to
  diagnose a sync, a retried step never fetches twice, and digest rules change without touching the
  providers.
- **Versioned rows** give the history, concurrent-edit protection and recoverable deletes in one
  table, with no separate edit log.
- **One household**: there is no household table; every member is in it.
