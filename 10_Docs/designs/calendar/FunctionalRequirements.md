# Shared household calendar: functional specification

December 11, 2026

## Overview and scope

Each household gets one shared calendar that combines events pulled from members' Google and iCloud calendars with events created directly in the app. Every event is tagged to the household member or members it belongs to.

**In scope for v1**

- Linking Google Calendar (OAuth) and iCloud Calendar (CalDAV)
- One-way pull of external events into the shared calendar on a configurable schedule
- A per-user rules engine controlling how each synced event appears
- Merging duplicate events that appear on several members' calendars
- Creating and editing events directly on the shared calendar, with an edit log

**Out of scope for v1**

- Writing events back to Google or iCloud (two-way sync)
- Calendar providers other than Google and iCloud
- Multiple shared calendars per household, or users belonging to several households

## Concepts and roles

| Term           | Definition                                                                                            |
| -------------- | ----------------------------------------------------------------------------------------------------- |
| Household      | A group of users who share one calendar. Each user belongs to exactly one household.                  |
| Member         | A user in a household. Every member can see the shared calendar.                                      |
| Linked account | A member's connection to Google Calendar or iCloud Calendar. A member may link one or both providers. |
| Synced event   | An event pulled from a linked account. Read-only in the app.                                          |
| Native event   | An event created directly on the shared calendar. Editable by any member.                             |
| Tag            | A link between an event and a household member. An event can carry several tags.                      |
| Rule           | A member's condition-and-action pair that decides how that member's synced events appear.             |

## Provider linking

Google links through OAuth; iCloud links through CalDAV with an app-specific password, because Apple offers no OAuth for calendar access.

**Google Calendar**

1. The member chooses "Link Google Calendar."
2. The app opens Google's OAuth consent screen requesting read-only calendar access.
3. On approval, the app stores the refresh token encrypted and runs a first sync.

**iCloud Calendar**

1. The member chooses "Link iCloud Calendar."
2. The app explains how to create an app-specific password at account.apple.com, with a link and short instructions.
3. The member enters their Apple ID email and the app-specific password.
4. The app verifies the credentials against iCloud's CalDAV server, stores the password encrypted, and runs a first sync.

**Requirements**

- Credentials are stored encrypted and never shown again after entry.
- A member can see each linked account's status: connected, last sync time, or error.
- All calendars within a linked account are pulled; filtering happens through rules, not calendar selection.

## Sync behavior

Sync is a one-way pull from each linked account into the shared calendar, on a schedule each member sets per linked account.

| Setting           | Default    | Allowed range         | Configured per            |
| ----------------- | ---------- | --------------------- | ------------------------- |
| Sync interval     | 15 minutes | 5 minutes to 24 hours | Member and linked account |
| Look-back window  | 30 days    | 0 days to 1 year      | Member and linked account |
| Look-ahead window | 6 months   | 1 day to 1 year       | Member and linked account |

The 5-minute floor keeps usage within Google's API quotas.

**Each sync run**

1. Fetch events in the window that are new or changed since the last run.
2. Apply the member's rules to each event (see Privacy rules engine).
3. Match each event against existing events to merge duplicates (see Duplicate merging).
4. Create, update, or remove events on the shared calendar to match.

**Requirements**

- New upstream events appear on the next sync.
- Changes made upstream overwrite the synced copy on the next sync.
- Events deleted upstream are removed from the shared calendar on the next sync.
- Recurring events are expanded into occurrences within the window; changes to a single occurrence are respected.
- A "Sync now" action runs an immediate sync for a linked account, outside the schedule.

## Privacy rules engine

Each member controls how their synced events appear through an ordered list of rules; a new member has no rules, so every event comes in with full details.

**How rules work**

- Each rule has one condition and one action.
- Rules are evaluated in the order the member sets. The first matching rule decides the action.
- An event no rule matches uses the member's default action. The default action starts as "Show in full."
- Rules apply only to that member's synced events, never to native events or other members' events.
- When a member adds, edits, or reorders rules, the new rules apply to their existing synced events right away, without waiting for the next sync.

**Conditions**

| Condition                                   | Example                |
| ------------------------------------------- | ---------------------- |
| Title or notes contain a keyword            | Contains "#private"    |
| Event is all-day                            | All-day events         |
| Event falls within set hours and days       | Weekdays 9:00 to 17:00 |
| Event comes from a specific source calendar | Google calendar "Work" |

**Actions**

| Action       | What other members see            |
| ------------ | --------------------------------- |
| Show in full | Title, time, location, and notes  |
| Show as busy | A "Busy" block with the time only |
| Hide         | Nothing; the event is not added   |

Keyword rules let members control single events from Google or iCloud without managing separate calendars.

## Duplicate merging

When the same event appears on several members' calendars, it shows once on the shared calendar, tagged to all of them.

- Events match when they share the same event identifier (the iCalendar UID), which invitations keep across Google and iCloud.
- The merged event carries a tag for every member whose calendar it came from.
- Each member's rules are evaluated separately, and the strictest result wins: Hide over Show as busy, and Show as busy over Show in full.
- If one member's rules hide the event, it is hidden for the whole household, even though it is on other members' calendars too.
- If the event is removed from one member's calendar, that member's tag is removed. The event disappears only when it is gone from every source.

## Native events

Any household member can create, edit, or delete a native event, and every change is recorded in the event's edit log.

**Requirements**

- A native event has a title, start and end time (or all-day), and optional location and notes.
- A native event can be tagged to one or more members.
- Any member can edit or delete any native event, regardless of who created it.
- Native events are not affected by any member's privacy rules.
- Native events stay on the shared calendar only and are never pushed to Google or iCloud.

**Edit log**

- Each event records its creation and every later change.
- Each entry shows who made the change, when, and which fields changed, with old and new values.
- Deleting an event creates a log entry. Deleted events stay recoverable from the log.

## Synced events

Synced events are read-only in the app, because the next sync would overwrite any local edit; members change them in Google or iCloud.

- The event's details (title, time, location, notes) cannot be edited in the app.
- The app shows which member and provider the event came from.
- Any member can add or remove extra tags on a synced event, for example tagging a child on a parent's pickup event. These tags live only in the app and survive later syncs.
- Tag changes on synced events are recorded in the event's edit log.

## Disconnection, removal, and sync failures

| Situation                                                  | Behavior                                                                                                         |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Member unlinks a provider                                  | Syncing stops and that member's events from the provider are removed. Merged events lose only that member's tag. |
| Member is removed from the household                       | Whoever removes them chooses whether to keep or remove the member's synced and native events.                    |
| Sync fails (expired Google token, revoked iCloud password) | Syncing stops for that linked account. Last-synced events stay. The member is prompted to reconnect.             |

Member removal is expected to be rare, so v1 keeps it to the single keep-or-remove choice.

## Open questions and future work

**Open questions**

- [x] How do members join a household, and who can invite or remove members? A household manager invites them by email (they become guests in the Entra tenant and sign in with Google or an emailed code), and can remove them; see [sign-in.md](../../sign-in.md).
- [ ] Should rule changes apply to existing synced events immediately, as drafted, or only from the next sync?
- [ ] Does the app send reminders or notifications for events?
- [ ] Which calendar views are needed (day, week, month, agenda) and can members filter by person?
- [ ] How should repeated sync failures be surfaced to other household members, if at all?

**Future work**

- Two-way sync, pushing native events to members' Google or iCloud calendars
- Additional providers such as Outlook
