# Todos: system design

One new todo area holds the whole feature. A `todo-manager` module carries the use cases, and a `todo-access` module owns a new `todo` schema in Postgres, including the balance ledger. The worker's existing 1-minute timer also creates recurring todos. Elsewhere, startup also migrates the `todo` schema, removing a member also frees their todos, and the web app calls the new manager (the calendar page too, for dated todos).

Requirements: [functional-requirements.md](functional-requirements.md). Structure: [todos.design.json](todos.design.json), shown by `just map`.

## Services

| Service                          | New or changed | What it encapsulates                                                                                                                                 |
| -------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `todo-manager/todos`             | New            | A member's todos: own, assigned and up for grabs, repeats, claiming, done and deleted todos, suggestions, photos, and dated todos for the calendar   |
| `todo-manager/lists`             | New            | Shared and private lists                                                                                                                             |
| `todo-manager/rewards`           | New            | Rewards, approval, payments, adjustments and balances                                                                                                |
| `todo-manager/repeats`           | New            | Run by the worker's timer: creates each recurring occurrence when it is due to appear, and records the one it replaces as missed                     |
| `todo-access/todos`              | New            | Todos and their versions, repeats, suggestions and photos; migrates the `todo` schema; private-list visibility, the 30-day restore, first claim wins |
| `todo-access/lists`              | New            | Lists, and the check that a list made private holds only its creator's todos                                                                         |
| `todo-access/ledger`             | New            | The append-only ledger; approving a todo and crediting its reward in one transaction                                                                 |
| `startup-manager`                | Changed        | Also migrates the `todo` schema                                                                                                                      |
| `account-manager/members#remove` | Changed        | Also calls `todo-access/todos#removeMember`                                                                                                          |

Managers check roles and ownership by reading the actor from `user-access/members#get`. Every change carries the version the member saw (`seen`); a stale one fails with `TodoChanged` and the current todo (FR-8). The accesses share the module's `TodoStore`, private to the package, and reach Postgres through `database-utility`; photos go through `storage-utility`. The worker's timer calls `repeats#advance` beside `calendar-manager/sync#sync`.

## Main flows

1. **A rewarded chore (FR-17, 18, 20):** `todos#checkOff` → `todo-access/todos#checkOff` appends a waiting version. A manager opens `rewards#waiting`, then `rewards#approve` → `ledger#approve` appends the done version and the reward entry in one transaction; the entry's unique `todo_id` credits it once.
2. **Recurring (FR-27–31):** the timer calls `repeats#advance` → `todo-access/todos#advance(today)`, which, for each repeat whose next occurrence is due to appear, copies its template into a new occurrence and marks a still-open earlier one missed. A unique key on (`repeat_id`, `occurs_on`) makes a second run a no-op. An after-done repeat gets its next date only when its occurrence is checked off.
3. **Claiming (FR-14):** `todos#claim` → `todo-access/todos#claim`, which appends a claimed version from the up-for-grabs one; the unique `previous_id` lets only the first claim land, and the second gets `Taken`.
4. **Removing a member (FR-45, 46):** the page calls `rewards#balances` to show a balance that isn't zero, then `account-manager/members#remove` → … → `todo-access/todos#removeMember` → `user-access/members#remove`.

## Data

All new, in the `todo` schema; no existing data changes.

- `holds`: lookup, `own`, `assigned`, `open` (up for grabs; claimed when it has a holder).
- `todo_states`: lookup, `open`, `waiting`, `done`, `missed`. Overdue and expired are worked out from the dates when reading.
- `repeat_kinds`: lookup, `weekdays`, `weeks`, `monthly`, `yearly`, `after_done`.
- `entry_kinds`: lookup, `reward`, `payment`, `adjustment`.
- `lists`: name, private, archived date. Deleting one removes the row; its todos move to no list.
- `repeats`: a repeating todo's rule: kind, weekdays, interval, days ahead, next date, ended.
- `todos`: every version of every todo, append-only like `kitchen.grocery_items`: title, note, list, hold, holder, who assigned it, due or expire-by date, reward in cents, state, who did it and when, send-back reason, and for an occurrence its repeat and date. A repeat's template is a `todos` row that is never listed.
- `photos`, `todo_photos`, `suggestion_photos`: each uploaded photo once, and each version's or suggestion's photos in order.
- `suggestions`: waiting suggestions only: for whom, title, note, due date.
- `ledger_entries`: member, kind, signed amount in cents, the approved todo version (unique) or a note. Never changed or deleted.

## Requirements

| Requirements | Provided by                                                                                                  |
| ------------ | ------------------------------------------------------------------------------------------------------------ |
| FR-1         | `todos#add` (and `assign`, `post`)                                                                           |
| FR-2, 3, 5   | `todos#list`, by member, open or done; `todos#uncheck`. The empty state is the page's                        |
| FR-4, 10, 16 | Ownership and role checks in `todos#update`, `remove`, `checkOff`; `todos#reassign`                          |
| FR-6         | `todos#deleted`, `todos#restore`, within 30 days                                                             |
| FR-7         | The page shows a change as done only when its call succeeds                                                  |
| FR-8         | `seen` on every change; `TodoChanged` with the current todo                                                  |
| FR-9, 11     | `todos#assign`, `todos#checkOff`                                                                             |
| FR-12        | Expiry worked out when reading; `checkOff` refuses an expired todo; `todos#reoffer`                          |
| FR-13–15     | `todos#post`, `claim`, `release`                                                                             |
| FR-17–21     | `rewards#reward`, `waiting`, `approve`, `sendBack`; `checkOff` decides waiting or done                       |
| FR-22–26     | `rewards#pay`, `adjust`, `balances`, `entries`                                                               |
| FR-27–31     | A repeat on `todos#add`, `assign`, `post`; `repeats#advance` from the worker's timer                         |
| FR-32        | `scope` on `todos#update` and `remove`                                                                       |
| FR-33–35     | `todos#suggestions`, `suggest`, `accept`, `dismiss`, `withdraw`                                              |
| FR-36–42     | `lists#list`, `get`, `add`, `update`, `archive`, `unarchive`, `remove`; moving a todo is `todos#update`      |
| FR-38        | Private-list todos are left out by `todo-access` for anyone but the owner                                    |
| FR-43, 44    | The calendar page calls `todos#calendar`; it filters by member and hides todos as a group itself             |
| FR-45, 46    | `todo-access/todos#removeMember` from `account-manager/members#remove`; `rewards#balances` before confirming |

## What you need to provide

Nothing. Photos use the existing storage bucket.

## Decisions

- 2026-12-21: The balance lives in the todos area: a `todo-manager` service for rewards and balances over a `todo-access` ledger in the `todo` schema. Approving a todo and crediting its reward happen in one transaction, so a reward is credited once (FR-18). A separate allowance area was rejected: it would need a cross-area job for credits, and no requirement needs earning outside todos yet.
- 2026-12-21: The calendar page reads dated todos from `todo-manager` itself, as it does planned meals; `calendar-manager` doesn't learn about todos (FR-43, 44).
- 2026-12-21: Recurring todos are created ahead by the worker: a `todo-manager` service driven by the worker's timer creates each due occurrence as a real row and records missed ones (FR-27–31). Creating them when todos are read was rejected: reads would write and race, and nothing would happen on days nobody opens the app.
- 2026-12-21: Todos are versioned rows like `kitchen.grocery_items`, so who did it and when (FR-5), restoring (FR-6) and refusing a change made from a stale version (FR-8, 14) come from one mechanism.
- 2026-12-21: Overdue and expired are worked out from the dates when reading, not by a timer (FR-12, 20).
- 2026-12-21: A repeat's template is a hidden `todos` row, so "this and all later" edits (FR-32) reuse versioning and photos. Template columns on `repeats` were rejected as a copy of most of `todos`.
- 2026-12-21: Suggestions stay in `todo-manager/todos`, as meal suggestions do in `kitchen-manager/plan`. Suggestions are deleted when accepted, dismissed or withdrawn, so the suggester can't tell which (FR-35).
- 2026-12-21 (build): Corrections found while building. The managers also read what they check before changing it: `todos#add`, `assign`, `post` and `update` call `todo-access/lists#get` to check the list a todo goes on (FR-38, 39, 42); `todos#add`, `assign`, `suggest`, `uncheck` and `lists#add` call `user-access/members#get` for the actor or recipient; `todos#reassign`, `reoffer` and `release` and `rewards#reward`, `approve` and `sendBack` call `todo-access/todos#get`; `rewards#balances` calls `user-access/members#list`. The tables each access operation touches are listed as the code touches them.
- 2026-12-21 (build): `todo-access/todos#checkOff` takes `today`, so an after-done repeat's next date is counted from the household's day. "Today" is the household's day in an optional `HOUSEHOLD_TIME_ZONE` setting (an IANA zone such as `America/Chicago`), the server's zone when it isn't set.
- 2026-12-21 (build): `photo` takes the viewer (`todo-manager/todos#photo(actorId, photoId)`, `todo-access/todos#photo(viewerId, photoId)`): a photo is served only for a todo the viewer may read or a suggestion to or from them, so a private list's photos stay private (FR-38).
- 2026-12-21 (build): The unique key on (`repeat_id`, `occurs_on`) is a partial index over first versions only (`WHERE version = 1`), since every later version of an occurrence repeats both. `todos.list_id` is `ON DELETE SET NULL`, so deleting a list leaves its todos on no list (FR-41).
- 2026-12-21 (build): `removeMember` also deletes todos on the member's private lists, with the lists (FR-45). `lists#remove` with `todos: "remove"` deletes them only for a private list; a shared list's todos always stay (FR-41).
- 2026-12-21 (build): The worker now needs the bucket's settings: the todos service it uses for repeats also keeps photos.

## Open questions

- None.
