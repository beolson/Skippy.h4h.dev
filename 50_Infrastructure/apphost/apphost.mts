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

// System startup: `skippy startup` (the CLI) runs the startup tasks, such as migrations, then
// exits. Apps start only after it succeeds.
const startup = withTelemetry(
  builder
    .addJavaScriptApp("startup", "../../20_Apps/skippy-cli", { runScriptName: "startup" })
    .withPnpm()
    .withReference(db)
    .waitFor(db),
);

// Runs queued jobs and durable workflows.
withTelemetry(
  builder
    .addJavaScriptApp("worker", "../../20_Apps/skippy-worker", { runScriptName: "start" })
    .withPnpm()
    .withReference(db)
    .waitForCompletion(startup),
);

withTelemetry(
  builder
    .addViteApp("web", "../../20_Apps/skippy-web")
    .withPnpm()
    .withExternalHttpEndpoints()
    .withHttpHealthCheck({ path: "/health" })
    .withReference(db)
    .waitForCompletion(startup),
);

await builder.build().run();
