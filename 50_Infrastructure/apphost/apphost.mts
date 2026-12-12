import { createBuilder, OtlpProtocol } from "./.aspire/modules/aspire.mjs";

const builder = await createBuilder();

// Effect exports OTLP over HTTP, and only the signals named here.
const withTelemetry = <
  T extends {
    withOtlpExporter(options: { protocol: OtlpProtocol }): T;
    withEnvironment(name: string, value: string): T;
  },
>(
  resource: T,
) =>
  resource
    .withOtlpExporter({ protocol: OtlpProtocol.HttpProtobuf })
    .withEnvironment("OTEL_TRACES_EXPORTER", "otlp")
    .withEnvironment("OTEL_METRICS_EXPORTER", "otlp")
    .withEnvironment("OTEL_LOGS_EXPORTER", "otlp");

// Apps read the connection from DB_URI.
const db = builder.addPostgres("postgres").withDataVolume().addDatabase("db");

// The key that encrypts linked accounts' credentials (CREDENTIALS_KEY). Generated once and kept in
// the apphost's secrets: lose it, and every account must be linked again.
const credentialsKey = builder.addParameterWithGeneratedValue(
  "credentials-key",
  { minLength: 64, lower: true, upper: true, numeric: true, special: false },
  { secret: true, persist: true },
);

// Google Calendar, when its OAuth client is configured (see SystemSetup.md):
//   aspire secret set Parameters:google-client-id <id>
//   aspire secret set Parameters:google-client-secret <secret>
//   aspire secret set Parameters:google-redirect-uri http://localhost:5180/accounts/google/callback
// Without them the app runs, and offers only iCloud.
const configuration = await builder.getConfiguration();
const googleRedirectUri = await configuration.getConfigValue("Parameters:google-redirect-uri");
const google =
  (await configuration.getConfigValue("Parameters:google-client-id")) && googleRedirectUri
    ? {
        clientId: builder.addParameter("google-client-id"),
        clientSecret: builder.addParameter("google-client-secret", { secret: true }),
        redirectUri: builder.addParameter("google-redirect-uri"),
        // Google redirects to exactly the registered URI, so the web app keeps its port.
        port: Number(new URL(googleRedirectUri).port) || null,
      }
    : undefined;

/** The settings every app that builds UserAccess or CalendarAccess needs. */
const withCredentials = <T extends { withEnvironment(name: string, value: unknown): T }>(
  resource: T,
) => {
  const withKey = resource.withEnvironment("CREDENTIALS_KEY", credentialsKey);
  return google
    ? withKey
        .withEnvironment("GOOGLE_CLIENT_ID", google.clientId)
        .withEnvironment("GOOGLE_CLIENT_SECRET", google.clientSecret)
        .withEnvironment("GOOGLE_REDIRECT_URI", google.redirectUri)
    : withKey;
};

// System startup: `skippy startup` (the CLI) runs the startup tasks, such as migrations, then
// exits. Apps start only after it succeeds.
const startup = withCredentials(
  withTelemetry(
    builder
      .addJavaScriptApp("startup", "../../20_Apps/skippy-cli", { runScriptName: "startup" })
      .withPnpm()
      .withReference(db)
      .waitFor(db),
  ),
);

// Runs queued jobs and durable workflows: syncing calendars, removing unlinked accounts.
withCredentials(
  withTelemetry(
    builder
      .addJavaScriptApp("worker", "../../20_Apps/skippy-worker", { runScriptName: "start" })
      .withPnpm()
      .withReference(db)
      .waitForCompletion(startup),
  ),
);

const web = withCredentials(
  withTelemetry(
    builder
      .addViteApp("web", "../../20_Apps/skippy-web")
      .withPnpm()
      .withExternalHttpEndpoints()
      .withHttpHealthCheck({ path: "/health" })
      .withReference(db)
      .waitForCompletion(startup),
  ),
);
if (google?.port) {
  const port = google.port;
  await web.withHttpEndpointCallback(async (endpoint) => endpoint.port.set(port));
}

await builder.build().run();
