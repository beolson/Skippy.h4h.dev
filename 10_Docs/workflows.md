# Background jobs and workflows

Two mechanisms, both from Effect 4 itself (`effect/persistence` and `effect/workflow`). Never use the Effect 3 packages `@effect/workflow` or `@effect/cluster`.

| Need                                          | Use                                         |
| --------------------------------------------- | ------------------------------------------- |
| One manager hands work to another             | A **job** (`Job.make`, `Job.worker`)        |
| A long-running process that survives restarts | A **workflow manager** (`Manager.workflow`) |

Often both work together: a job starts a workflow manager. See [system-taxonomy.md](system-taxonomy.md#manager-to-manager-queued-jobs) for how they fit the layer rules.

## Where they run

`20_Apps/skippy-worker` runs job workers and workflows, so restarting `web` doesn't interrupt them. It is registered in the apphost as `worker`.

- **Jobs** run on `JobQueue`, a technology-neutral port in `40_Ifx/service-ifx`. Apps provide it from the `QueueUtility` contract (`30_Packages/40-skippy-queue-utility-contract`) with `Job.queueFrom(QueueUtility)`, and `QueueUtilityPostgres` (`30_Packages/40-skippy-queue-utility-postgres`) stores the jobs in Postgres. `web` only enqueues them.
- **Workflows** run on the cluster workflow engine (`effect/cluster` `ClusterWorkflowEngine`), with this process as the single runner. Its state is kept in Postgres. `skippy startup` creates those tables; the worker builds its storage without migrations (see [persistence.md](persistence.md#tables-and-migrations)).
- A job that keeps failing is **dead-lettered** after its `maxAttempts`: logged as an error, counted in `job_dead_lettered`, and never run again. See [system-taxonomy.md](system-taxonomy.md#manager-to-manager-queued-jobs).
- In-memory versions (`Job.queueMemory`, `WorkflowEngine.layerMemory`) are for tests only.

## Rules for workflow code

- Put side effects in activities (`Activity.make`), and make them safe to retry.
- Use `DurableClock.sleep` to wait. A short sleep (60 seconds or less by default) is kept in memory; a longer one is persisted.
- Job handlers are delivered at least once, so they must be safe to repeat. `Workflow.make`'s `idempotencyKey` makes repeated starts of the same execution harmless.
- The workflow APIs are marked unstable. Check the docs bundled with the installed `effect` version: `node_modules/effect/src/workflow`.

## Testing

- Test a workflow manager alone, in its package, with stubs of what it calls, `WorkflowEngine.layerMemory` and `TestClock` to skip past durable sleeps.
- Test a whole chain (one manager queues a job, the worker hands it to another manager) in `20_Apps/skippy-worker`, on `Job.queueMemory`. It lives in the app because only an app may assemble two managers.

[Durable workflows](building-services.md#durable-workflows) and [jobs](building-services.md#jobs) show both.
