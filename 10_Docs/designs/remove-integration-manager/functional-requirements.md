# Remove IntegrationManager

## Overview

IntegrationManager was split from the other managers by who drives it (the worker), not by area of the business. Syncing belongs to the calendar and removal belongs to accounts. This change moves each to its own module, so removal no longer needs a job and syncing needs only one. Members see the same features, with the differences below.

## Scope

**In scope**

- Syncing moves to CalendarManager, as one method that finds the accounts that are due and syncs them.
- Unlinking an account and removing a member delete their data directly, not in a background job.
- A manager service asks for a sync through one queued job, `sync-calendars`, even within CalendarManager.
- The IntegrationManager packages, `sweep`, and the `sync-account`, `remove-account` and `remove-member` jobs are removed.

**Out of scope**

- The sync rules, the providers, and the database tables.
- Replacing the durable workflow engine.

## Functional requirements

### Syncing

- **FR-1:** An account syncs on its own schedule, as today.
- **FR-2:** Sync now, reconnecting an account, and choosing its calendars for the first time each make the account due now. Its sync starts at once, or within about a minute if the job is lost.
- **FR-3:** Choosing calendars for the first time starts one sync, not two.
- **FR-4:** Reconnecting an account whose calendars were never chosen starts no sync.
- **FR-5:** A slow or failing account doesn't delay the others.
- **FR-6:** A sync interrupted by a worker restart resumes.

### Unlinking an account

- **FR-7:** When unlinking reports success, the account, its calendars and its events are gone.
- **FR-8:** If a sync of the account is running, unlinking waits for the step it is in. Nothing from that sync comes back afterwards.
- **FR-9:** If unlinking fails part way, the account no longer syncs, stays on the accounts page as "Being removed", and can be unlinked again to finish.

### Removing a member

- **FR-10:** Removing a member with their events deletes their accounts' data and their tags first, and the member last.
- **FR-11:** If that fails part way, the member is still in the household and a manager can remove them again to finish. Data already deleted stays deleted.
- **FR-12:** Removing a member and keeping their events works as today.

## Decisions

- 2026-12-16: IntegrationManager is removed. Managers split by area of the business; services within a manager split by who drives them.
- 2026-12-16: `sweep` is dropped. `sync` claims the due accounts as its first step.
- 2026-12-16: The cleanup service and its jobs are dropped. Unlinking and removing a member delete the data directly, giving up the job's automatic retry.
- 2026-12-16: A manager service never calls another directly, even in the same module; it queues a job. So asking for a sync stays a queued job, and QueueUtility stays.
- 2026-12-16: The job carries no account. The caller makes the account due, then queues `sync-calendars`, which syncs whatever is due. `sync` keeps one way of working for the job and the timer.
- 2026-12-16: The worker's timer stays at one minute.
- 2026-12-16: Each account's sync stays a durable workflow, private to the sync service.
- 2026-12-16: CalendarManager's contract gets its own `AccountNotFound`, so it no longer imports AccountManager's contract.

## Open questions

- None.
