# The design format

The format is defined in `40_Ifx/system-map/src/design/format.ts`, and how a design is applied in `apply.ts` beside it. If this page and the code disagree, the code is right.

```jsonc
{
  "designVersion": 1,
  "title": "Read receipts",
  "summary": "Why, and what it enables.",
  "services": [
    {
      // A new service: className, kind and package are required.
      "className": "ReceiptManagerAudits",
      "kind": "manager", // manager | engine | resource-access | utility
      "package": "@acme/receipt-manager-contract", // the contract package
      "notes": "Shown in the details panel.",
      "operations": [
        {
          "name": "confirm",
          "signature": "confirm(messageId: number): Effect.Effect<Receipt, ReceiptRejected>",
          "calls": ["receipt-engine#judge", "message-access#storeReceipt", "job:receipt"],
        },
      ],
    },
    {
      // An existing service: its id, and only what changes.
      "id": "@acme/message-access-contract/message-access",
      "operations": [{ "name": "markDelivered", "remove": true }],
    },
  ],
  "types": [
    {
      "name": "Receipt",
      "package": "@acme/receipt-manager-contract",
      "source": "export class Receipt extends Schema.Class<Receipt>(\"Receipt\")({ … }) {}",
    },
  ],
  "tables": [
    {
      "name": "receipts",
      "package": "@acme/message-access-postgres", // the implementation package that owns it
      "schema": "message", // the Postgres schema; "public" if left out
      "columns": [
        { "name": "id", "type": "bigint", "primaryKey": true, "notNull": true, "hasDefault": true },
        {
          "name": "message_id",
          "type": "bigint",
          "notNull": true,
          "references": { "table": "messages", "column": "id" },
        },
      ],
    },
  ],
  "jobs": [
    {
      "id": "receipt",
      "package": "@acme/receipt-manager-contract",
      "handler": {
        "client": "@acme/worker",
        "calls": ["receipt-manager/audits#confirm"],
      },
    },
  ],
  "clients": [
    {
      "id": "@acme/web",
      "calls": ["welcome-manager#greet", "receipt-manager/audits#confirm"],
    },
  ],
}
```

The file itself is plain JSON, without comments or trailing commas. Every item can have `notes`.

## Ids

- **Service:** the contract's key, `<package>/<name>`. It is derived from `className` when left out: `ReceiptManager` becomes `receipt-manager`, and `ReceiptManagerAudits` becomes `receipt-manager/audits`.
- **Table:** `<package>/<SQL name>`.
- **Job:** the name given to `Job.make`. **Client:** the app's package name.
- Operations are matched within their service by name, columns within their table by SQL name, and types by name and package.

An id the code doesn't have adds the item, a known one changes it, and `"remove": true` removes it. A mistyped id for an existing item is therefore read as a new one, and usually shows up as a missing field.

## Calls

| Written as              | Means                                             |
| ----------------------- | ------------------------------------------------- |
| `<service>#<operation>` | calls the operation                               |
| `<service>`             | depends on the service, with no known operation   |
| `job:<id>`              | queues a job                                      |
| `table:<table>`         | touches a table                                   |

Name a service by its id, or by its name (`message-access`, `calendar-access/events`) when only one has it. Name a table by its id or its SQL name.

- An operation's `calls` lists **every** call it makes, in order. Any call the code makes that isn't listed is removed. Leave `calls` out to keep the code's calls.
- The same goes for a client's `calls` and a job handler's. To add one call to a client, list its existing calls too.
- For a service with several implementations, such as one per provider, the calls apply to each of them.

## Required for a new item

| Item      | Needs                                                           |
| --------- | --------------------------------------------------------------- |
| Service   | `className`, `kind`, `package`                                  |
| Operation | `name`, `signature`; `calls` too, or its chain is drawn empty   |
| Type      | `name`, `package`, `source`                                     |
| Table     | `name`, `package`, and `schema` unless it belongs in `public`   |
| Column    | `name`, `type`                                                  |
| Job       | `id`, `package`; `handler` too, or nothing is shown running it  |

## Columns

`type` is the Drizzle builder's name: `bigint`, `text`, `timestamp`, `boolean`. The optional fields are `notNull`, `primaryKey`, `unique`, `hasDefault`, `enumValues` (for a text enum's values), `references` and `property` (the SQL name in camel case when left out).

The format has no field for an identity column, an index, a composite key or a constraint over several columns. State those in the table's or column's `notes`.

## Restating isn't changing

A signature, type or column that matches the code, whitespace aside, isn't marked as a change. Neither are calls that match the code's, in any order.

## Problems

Errors fail `just design`: calling something that doesn't exist, removing something that isn't there, a new item without a field it needs, a reference to a missing table or column, or an unknown key. A warning says that something unchanged still uses what the design removes. The call is dropped from the drawing, but code has to change there, so give that operation its new `calls`.
