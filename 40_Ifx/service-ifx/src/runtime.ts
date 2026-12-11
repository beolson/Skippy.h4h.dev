import { Layer } from "effect";
import { AppConfig } from "./config";
import { LoggingLayer } from "./logging";
import { TelemetryLayer } from "./telemetry";

/** Configuration, logging and telemetry. Every app's runtime is built on this layer. */
export const RuntimeLayer = Layer.mergeAll(LoggingLayer, TelemetryLayer).pipe(
  Layer.provideMerge(AppConfig.layer),
);
