# The sample workspace

A small system built on `@h4hkit/service-ifx`, kept as a fixture for `system-map`'s integration test (`test/workspace.test.ts`). It is the welcome sample that once lived in `30_Packages`: managers, engines, a ResourceAccess with two implementations, utilities, a job, a durable workflow and two clients.

It is analyzed, never run, so it has no tests or migrations of its own. Its packages are pnpm workspace members only so their imports resolve; `system-map` skips `__fixtures__` folders when it maps the real workspace.
