# Background jobs and workflows

Two mechanisms, both from Effect 4 itself (`effect/persistence` and `effect/workflow`). Never use the Effect 3 packages `@effect/workflow` or `@effect/cluster`.

| Need                                          | Use                                         |
| --------------------------------------------- | ------------------------------------------- |
| One manager hands work to another             | A **job** (`Job.make`, `Job.worker`)        |
| A long-running process that survives restarts | A **workflow manager** (`Manager.workflow`) |

Often both work together: a job starts a workflow manager. See [system-taxonomy.md](system-taxonomy.md#manager-to-manager-queued-jobs) for how they fit the layer rules.

## Where they run

`20_Apps/skippy-worker` runs job workers and workflows, so restarting `web` doesn't interrupt them. It is registered in the apphost as `worker`.

- **Jobs** run on `QueueUtility`, a technology-neutral contract in `40_Ifx/service-ifx`. Apps use `QueueUtilityPostgres` (`30_Packages/40-skippy-queue-utility-postgres`), which stores them in Postgres. `web` only enqueues them.
- **Workflows** run on the cluster workflow engine (`effect/cluster` `ClusterWorkflowEngine`), with this process as the single runner. Its state is kept in Postgres. `skippy startup` creates those tables; the worker builds its storage without migrations (see [persistence.md](persistence.md#tables-and-migrations)).
- A job that keeps failing is **dead-lettered** after its `maxAttempts`: logged as an error, counted in `job_dead_lettered`, and never run again. See [system-taxonomy.md](system-taxonomy.md#manager-to-manager-queued-jobs).
- In-memory versions (`QueueUtilityMemory`, `WorkflowEngine.layerMemory`) are for tests only.

## Rules for workflow code

- Put side effects in activities (`Activity.make`), and make them safe to retry.
- Use `DurableClock.sleep` to wait. A short sleep (60 seconds or less by default) is kept in memory; a longer one is persisted.
- Job handlers are delivered at least once, so they must be safe to repeat. `Workflow.make`'s `idempotencyKey` makes repeated starts of the same execution harmless.
- The workflow APIs are marked unstable. Check the docs bundled with the installed `effect` version: `node_modules/effect/src/workflow`.

## Testing

- `30_Packages/10-skippy-delivery-manager` tests the workflow manager alone, with a stub `MessageAccess`.
- `20_Apps/skippy-worker/src/delivery.test.ts` runs the whole chain in memory: `welcomeLater` → `DeliveryJob` → worker → `DeliveryManager` → `MessageAccess`. It lives in the app because only an app may assemble both managers.

Both use `TestClock` to skip past the durable sleep.
