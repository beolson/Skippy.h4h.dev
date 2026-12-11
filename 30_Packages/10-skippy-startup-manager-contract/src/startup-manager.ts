import { Manager } from "@h4hkit/skippy-service-ifx";
import { type Effect, Schema } from "effect";

/** A startup step failed, so the system must not start. */
export class StartupFailed extends Schema.TaggedError<StartupFailed>()("StartupFailed", {
  step: Schema.String,
  message: Schema.String,
}) {}

/**
 * System startup: the tasks that must finish, in order, before the apps start, such as bringing
 * each resource's storage up to date. It runs before the apps and their database are ready, so it
 * is a plain manager, not a durable workflow.
 */
export class StartupManager extends Manager.Contract<
  StartupManager,
  { start(): Effect.Effect<void, StartupFailed> }
>()("@h4hkit/skippy-startup-manager-contract/startup-manager") {}
