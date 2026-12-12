import { Effect, Layer, References } from "effect";
import { AppConfig } from "./config";

/** Sets the minimum log level from configuration. */
export const LoggingLayer = Layer.effect(
  References.MinimumLogLevel,
  Effect.map(AppConfig, (config) => config.logLevel),
);
