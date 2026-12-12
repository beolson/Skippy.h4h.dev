#!/usr/bin/env node
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Console, Effect } from "effect";
import { Command, Flag } from "effect/cli";
import { analyze, defaultIfx } from "./analyze/index";
import type { SystemMap } from "./model";
import { startServer } from "./server";
import { Versions } from "./versions";

const root = Flag.Directory("root", { mustExist: true }).pipe(
  Flag.withDescription("The workspace to analyze."),
  Flag.withDefault(process.cwd()),
);
const ifx = Flag.String("ifx").pipe(
  Flag.withDescription("The package that defines the service framework."),
  Flag.withDefault(defaultIfx),
);

const run = (rootDir: string, ifxPackage: string) =>
  Effect.try({
    try: () => analyze({ root: resolve(rootDir), ifx: ifxPackage }),
    catch: (error) =>
      new Error(`Analysis failed: ${error instanceof Error ? error.message : String(error)}`),
  });

const summary = (map: SystemMap) => {
  const operations = map.services.reduce((total, service) => total + service.operations.length, 0);
  return `${map.clients.length} clients, ${map.services.length} services, ${operations} operations, ${map.jobs.length} jobs, ${map.schema.tables.length} tables`;
};

const reportDiagnostics = (map: SystemMap) =>
  Effect.forEach(map.diagnostics, (each) =>
    Console.warn(
      `${each.rule ?? each.level}: ${each.message}${each.file ? ` (${each.file}:${each.line})` : ""}`,
    ),
  );

const json = Command.make(
  "json",
  {
    root,
    ifx,
    out: Flag.File("out").pipe(
      Flag.withAlias("o"),
      Flag.withDescription("Where to write the JSON."),
    ),
  },
  ({ root, ifx, out }) =>
    Effect.gen(function* () {
      const map = yield* run(root, ifx);
      writeFileSync(out, `${JSON.stringify(map, null, 2)}\n`);
      yield* reportDiagnostics(map);
      yield* Console.log(`Wrote ${out}: ${summary(map)}.`);
    }),
).pipe(Command.withDescription("Write the system map as JSON."));

class RulesBroken extends Error {}

const check = Command.make("check", { root, ifx }, ({ root, ifx }) =>
  Effect.gen(function* () {
    const map = yield* run(root, ifx);
    yield* reportDiagnostics(map);
    const broken = map.diagnostics.filter((each) => each.rule !== undefined);
    if (broken.length > 0) {
      return yield* Effect.fail(new RulesBroken(`${broken.length} rule violation(s).`));
    }
    yield* Console.log(`No rule violations: ${summary(map)}.`);
  }),
).pipe(
  Command.withDescription("Check the service packages against the rules; fails on any violation."),
);

const openBrowser = (url: string) => {
  const command =
    process.platform === "darwin" ? "open" : process.platform === "win32" ? "cmd" : "xdg-open";
  const args = process.platform === "win32" ? ["/c", "start", "", url] : [url];
  try {
    spawn(command, args, { stdio: "ignore", detached: true })
      .on("error", () => {})
      .unref();
  } catch {
    // No browser to open: the URL is printed anyway.
  }
};

const serve = Command.make(
  "serve",
  {
    root,
    ifx,
    port: Flag.Int("port").pipe(
      Flag.withAlias("p"),
      Flag.withDescription("The port to serve on, on 127.0.0.1."),
      Flag.withDefault(4310),
    ),
    open: Flag.Boolean("open").pipe(
      Flag.withDescription("Open the diagrams in a browser."),
      Flag.withDefault(false),
    ),
  },
  ({ root, ifx, port, open }) =>
    Effect.gen(function* () {
      let map = yield* run(root, ifx);
      yield* reportDiagnostics(map);
      const getMap = (refresh: boolean) => {
        if (refresh) map = analyze({ root: resolve(root), ifx });
        return map;
      };
      const uiDir = fileURLToPath(new URL("./ui/", import.meta.url));
      const versions = yield* Effect.acquireRelease(
        Effect.sync(() => Versions.at(resolve(root), ifx, () => map)),
        (versions) => Effect.sync(() => versions?.close()),
      );
      yield* Effect.acquireRelease(
        Effect.promise(() => startServer({ port, host: "127.0.0.1", uiDir, getMap, versions })),
        (server) => Effect.sync(() => server.close()),
      );
      const url = `http://127.0.0.1:${port}`;
      yield* Console.log(`${summary(map)}.\nSystem map: ${url} (Ctrl+C to stop)`);
      if (open) openBrowser(url);
      return yield* Effect.never;
    }).pipe(Effect.scoped),
).pipe(Command.withDescription("Serve the system map as diagrams."));

const serviceMap = Command.make("system-map").pipe(
  Command.withDescription(
    "Map a service-ifx workspace: its services, call chains and database schema.",
  ),
  Command.withSubcommands([check, json, serve]),
);

NodeRuntime.runMain(
  Command.run(serviceMap, { version: "0.0.0" }).pipe(Effect.provide(NodeServices.layer)),
);
