import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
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

// Apps read the connection from DB_URI. The volume is named so `just db-reset` can find it.
const db = builder
  .addPostgres("postgres")
  .withDataVolume({ name: "skippy-postgres-data" })
  .addDatabase("db");

// Photos (S3_*): Garage, S3-compatible object storage, as one node with its data in a volume. Its
// key is made afresh on each run, never stored: Garage gives a new default key the default bucket,
// whose objects stay in the volume.
const hex = (bytes: number) => randomBytes(bytes).toString("hex");
const s3 = { accessKeyId: `GK${hex(12)}`, secretAccessKey: hex(32), bucket: "skippy" };
const garage = builder
  .addContainer("garage", "docker.io/dxflrs/garage:v2.6.0")
  .withBindMount(
    fileURLToPath(new URL("../garage/garage.toml", import.meta.url)),
    "/etc/garage.toml",
    { isReadOnly: true },
  )
  .withVolume("/var/lib/garage", { name: "skippy-garage" })
  .withEnvironment("GARAGE_RPC_SECRET", hex(32))
  .withEnvironment("GARAGE_DEFAULT_ACCESS_KEY", s3.accessKeyId)
  .withEnvironment("GARAGE_DEFAULT_SECRET_KEY", s3.secretAccessKey)
  .withEnvironment("GARAGE_DEFAULT_BUCKET", s3.bucket)
  .withArgs(["/garage", "server", "--single-node", "--default-bucket"])
  .withHttpEndpoint({ targetPort: 3900 });
const garageEndpoint = garage.getEndpoint("http");

/** The photo store, for the apps that keep or read photos. */
const withStorage = <
  T extends { withEnvironment(name: string, value: unknown): T; waitFor(resource: unknown): T },
>(
  resource: T,
) =>
  resource
    .withEnvironment("S3_ENDPOINT", garageEndpoint)
    .withEnvironment("S3_ACCESS_KEY_ID", s3.accessKeyId)
    .withEnvironment("S3_SECRET_ACCESS_KEY", s3.secretAccessKey)
    .withEnvironment("S3_BUCKET", s3.bucket)
    .waitFor(garage);

// The key that encrypts linked accounts' credentials (CREDENTIALS_KEY). Generated once and kept in
// the apphost's secrets: lose it, and every account must be linked again.
const credentialsKey = builder.addParameterWithGeneratedValue(
  "credentials-key",
  { minLength: 64, lower: true, upper: true, numeric: true, special: false },
  { secret: true, persist: true },
);

// Seals the web app's session cookies (SESSION_KEY). Generated once and kept in the apphost's
// secrets: change it, and everyone signs in again.
const sessionKey = builder.addParameterWithGeneratedValue(
  "session-key",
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

// Sign-in with Entra, when its app registration is configured (see 10_Docs/features/sign-in/README.md):
//   aspire secret set Parameters:entra-tenant-id <tenant id>
//   aspire secret set Parameters:entra-client-id <application (client) id>
//   aspire secret set Parameters:entra-client-secret <secret>
//   aspire secret set Parameters:entra-redirect-uri http://localhost:5180/auth/callback
//   aspire secret set Parameters:bootstrap-manager-email <the first manager's email>
// Without them the app runs with dev sign-in only, and invitations stay local.
// `just uat` sets SKIPPY_UAT: tests sign in through dev sign-in, and never reach the tenant.
const uat = process.env["SKIPPY_UAT"] === "1";
const entraRedirectUri = await configuration.getConfigValue("Parameters:entra-redirect-uri");
const entra =
  !uat && (await configuration.getConfigValue("Parameters:entra-client-id")) && entraRedirectUri
    ? {
        tenantId: builder.addParameter("entra-tenant-id"),
        clientId: builder.addParameter("entra-client-id"),
        clientSecret: builder.addParameter("entra-client-secret", { secret: true }),
        redirectUri: builder.addParameter("entra-redirect-uri"),
        // Entra redirects to exactly the registered URI, so the web app keeps its port.
        port: Number(new URL(entraRedirectUri).port) || null,
      }
    : undefined;

// Who becomes a manager on first sign-in. UAT's manager signs in only through dev sign-in: `.test`
// is a reserved domain, and a bootstrap still needs an Entra identity in the tenant.
const bootstrapEmail = await configuration.getConfigValue("Parameters:bootstrap-manager-email");
const bootstrapEmails = [bootstrapEmail, "uat-manager@skippy.test"]
  .filter((each): each is string => typeof each === "string" && each.trim() !== "")
  .join(",");

/** The Entra registration, for the web app's sign-in and UserAccessMembers's invitations. */
const withEntra = <T extends { withEnvironment(name: string, value: unknown): T }>(resource: T) =>
  entra
    ? resource
        .withEnvironment("ENTRA_TENANT_ID", entra.tenantId)
        .withEnvironment("ENTRA_CLIENT_ID", entra.clientId)
        .withEnvironment("ENTRA_CLIENT_SECRET", entra.clientSecret)
        .withEnvironment("ENTRA_REDIRECT_URI", entra.redirectUri)
    : resource;

/**
 * The settings every app that reaches credentials needs (UserAccessCredentials, and the calendar
 * providers): the key, Google's client, Entra and the bootstrap managers.
 */
const withCredentials = <T extends { withEnvironment(name: string, value: unknown): T }>(
  resource: T,
) => {
  const withKey = withEntra(
    resource
      .withEnvironment("CREDENTIALS_KEY", credentialsKey)
      .withEnvironment("BOOTSTRAP_MANAGER_EMAILS", bootstrapEmails),
  );
  return google
    ? withKey
        .withEnvironment("GOOGLE_CLIENT_ID", google.clientId)
        .withEnvironment("GOOGLE_CLIENT_SECRET", google.clientSecret)
        .withEnvironment("GOOGLE_REDIRECT_URI", google.redirectUri)
    : withKey;
};

// System startup: `skippy startup` (the CLI) runs the startup tasks, such as migrations and the
// photo bucket, then exits. Apps start only after it succeeds. It gets no credential settings.
const startup = withStorage(
  withTelemetry(
    builder
      .addJavaScriptApp("startup", "../../20_Apps/skippy-cli", { runScriptName: "startup" })
      .withPnpm()
      .withReference(db)
      .waitFor(db),
  ),
);

// Runs queued jobs and durable workflows: syncing calendars, removing unlinked accounts, and
// making recurring todos (whose service keeps photos, so it has the bucket's settings).
withStorage(
  withCredentials(
    withTelemetry(
      builder
        .addJavaScriptApp("worker", "../../20_Apps/skippy-worker", { runScriptName: "start" })
        .withPnpm()
        .withReference(db)
        .waitForCompletion(startup),
    ),
  ),
);

const web = withStorage(
  withCredentials(
    withTelemetry(
      builder
        .addViteApp("web", "../../20_Apps/skippy-web")
        .withPnpm()
        .withExternalHttpEndpoints()
        .withHttpHealthCheck({ path: "/health" })
        .withReference(db)
        .withEnvironment("SESSION_KEY", sessionKey)
        // Dev sign-in, for `just dev` and UAT. A production build leaves it out, whatever this says.
        .withEnvironment("AUTH_DEV_LOGIN", "true")
        .waitForCompletion(startup),
    ),
  ),
);
// Entra and Google redirect to exactly the registered URIs: the web app keeps their port. Both
// should name the same one.
const fixedPort = entra?.port ?? google?.port;
if (fixedPort) {
  await web.withHttpEndpointCallback(async (endpoint) => endpoint.port.set(fixedPort));
}

await builder.build().run();
