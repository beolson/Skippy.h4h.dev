# Service guidelines

Skippy's standing decisions about its services, so they don't have to be made again in every design. They add to the core rules in the [`system-design-rules` skill](../../.agents/skills/system-design-rules/SKILL.md), which says what each layer is for, who may call whom and how services are named.

## Shape

- **Few, deep services.** Start from the fewest that do the job. Most of the logic lives in the ResourceAccess, not in more services. The calendar's first design had about 20 services; it was built with 4.
- **Start basic.** Rules engines, merging and other advanced behavior wait until a requirement needs them.
- **Variations are strategies inside one service:** one contract, a [base class](../../.agents/skills/system-design-rules/references/packages.md#base-classes) with the shared work, and one implementation per provider in its own package.

## Outside systems

- **Data lands before it is digested.** An external sync copies the provider's raw data into landing tables (ingest), then applies the rules into the app's tables (digest).
- **External grants are tracked.** Store which scopes a token was granted, so a new feature knows when to ask for more.

## Packages

Every package in `30_Packages` is named `skippy-<service>`, in the `@h4hkit` scope: `30_Packages/10-skippy-account-manager-contract` is `@h4hkit/skippy-account-manager-contract`. Every package today is listed in [building-services.md](../building-services.md#the-packages-today), and `just map` shows every service.

## The ResourceAccess modules today

### calendar-access

Split by what varies: only the provider's side differs by provider, so only it is a strategy. No caller has to choose a provider to read the schedule.

| Service                    | What it covers                                                      | Implementations                                                                                                            |
| -------------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `calendar-access/provider` | the provider's side: listing calendars, landing changes, digesting  | one per provider, chosen per account by a [strategy](../building-services.md#choosing-an-implementation-per-call-strategy) |
| `calendar-access/schedule` | which calendars sync, when, how it went; removing an account's data | `CalendarAccessSchedulePostgres`                                                                                           |
| `calendar-access/events`   | the shared calendar's events and members' changes to them           | `CalendarAccessEventsPostgres`                                                                                             |

The services share the `calendar` schema, which `schedule.migrate()` migrates. Each holds the module's `CalendarStore`, private to the package, which reads and writes the events' versions.

`CalendarAccessProviderBase` lands and digests changes in Postgres the same way for every provider. It lives in `30-skippy-calendar-access-postgres`, beside the schedule's and events' implementations. `GoogleCalendar` and `AppleCalendar` extend it, in `30-skippy-calendar-access-google` and `-apple`.

### kitchen-access

Split by what the kitchen keeps: the list, the recipes and the plan. All three name things through the module's shared `products` (what can be bought) and `dishes` (what is eaten).

| Service                    | What it covers                                                                    |
| -------------------------- | --------------------------------------------------------------------------------- |
| `kitchen-access/groceries` | the list's items and their versions, the stores, and photos; migrates `kitchen.*` |
| `kitchen-access/recipes`   | recipes, their ingredients, steps, source photos and reviews                      |
| `kitchen-access/meals`     | the planned meals and members' meal suggestions                                   |

Each holds the module's `KitchenStore`, private to the package, which resolves names to products and dishes. Photos are stored through `storage-utility`; `groceries` and `recipes` take it, `meals` doesn't.

### user-access

Split to put a boundary around the credentials.

| Service                   | What it covers                                                                      |
| ------------------------- | ----------------------------------------------------------------------------------- |
| `user-access/members`     | the household's members, and their guests in Entra; migrates `user.*`               |
| `user-access/accounts`    | the connected accounts and their status, never their credentials                    |
| `user-access/credentials` | connecting (Google OAuth, iCloud), and encrypting, opening and revoking credentials |

Only the services that call `credentials` can reach a secret, and the map shows which they are: AccountManager's `links`, CalendarManager's `calendars` and CalendarManager's `sync`. Only its layer reads `CREDENTIALS_KEY`, so an app that doesn't build it, such as `skippy startup`, never gets the key.
