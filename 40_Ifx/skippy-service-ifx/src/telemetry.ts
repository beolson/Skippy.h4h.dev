import { Layer } from "effect";
import { FetchHttpClient } from "effect/http";
import { Otlp, OtlpSerialization } from "effect/observability";

/**
 * Exports traces, metrics and logs over OTLP/HTTP, configured by the standard `OTEL_*` variables.
 * A signal is exported only when an endpoint and its `OTEL_<SIGNAL>_EXPORTER=otlp` variable are set,
 * so telemetry is off where Aspire isn't running, such as in unit tests.
 */
export const TelemetryLayer = Otlp.layerFromConfig().pipe(
  Layer.provide(OtlpSerialization.layerProtobuf),
  Layer.provide(FetchHttpClient.layer),
);
