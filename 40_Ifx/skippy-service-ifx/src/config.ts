import { Config, Context, Layer } from "effect";

const config = Config.all({
  logLevel: Config.LogLevel("LOG_LEVEL").pipe(Config.withDefault("Info")),
});

/** Typed configuration shared by every app, read from environment variables. */
export class AppConfig extends Context.Service<AppConfig, Config.Success<typeof config>>()(
  "@h4hkit/skippy-service-ifx/AppConfig",
) {
  static readonly layer = Layer.effect(AppConfig, config);
}
