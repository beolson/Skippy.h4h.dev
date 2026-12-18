import {
  CreateBucketCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { Utility } from "@h4hkit/service-ifx";
import {
  StorageError,
  StorageUtility,
  StoredObject,
} from "@h4hkit/skippy-storage-utility-contract";
import { Config, Effect, Option, Redacted } from "effect";

/** What the S3 client's `send` needs here: tests pass a fake. */
export interface Sender {
  send(command: unknown): Promise<unknown>;
}

interface S3Failure {
  readonly name?: string;
  readonly message?: string;
  readonly $metadata?: { readonly httpStatusCode?: number };
}

const statusOf = (error: unknown) => (error as S3Failure | undefined)?.$metadata?.httpStatusCode;

/** The store's own reason, so a refusal can be diagnosed: "AccessDenied (HTTP 403): …". */
export const reasonOf = (error: unknown): string => {
  const failure = (error ?? {}) as S3Failure;
  const status = statusOf(error);
  const name = failure.name && failure.name !== "Error" ? failure.name : "error";
  const message = failure.message && failure.message !== failure.name ? `: ${failure.message}` : "";
  return `${name}${status === undefined ? "" : ` (HTTP ${status})`}${message}`;
};

const isMissing = (error: unknown) => {
  const name = (error as S3Failure | undefined)?.name;
  return (
    name === "NoSuchKey" ||
    name === "NotFound" ||
    name === "NoSuchBucket" ||
    statusOf(error) === 404
  );
};

const failed = (what: string) => (cause: unknown) =>
  new StorageError({ message: `${what} failed: ${reasonOf(cause)}`, cause });

/** A store on `client`, in `bucket`. Exported for tests; apps use `StorageUtilityS3`. */
export const makeStorage = (client: Sender, bucket: string): StorageUtility["Service"] => {
  const send = (command: unknown) => Effect.tryPromise(() => client.send(command));
  return {
    migrate: Effect.fn("StorageUtility.migrate")(function* () {
      const exists = yield* send(new HeadBucketCommand({ Bucket: bucket })).pipe(
        Effect.as(true),
        Effect.catch((error) =>
          isMissing(error.cause)
            ? Effect.succeed(false)
            : Effect.fail(failed(`Checking bucket ${bucket}`)(error.cause)),
        ),
      );
      if (exists) return;
      yield* send(new CreateBucketCommand({ Bucket: bucket })).pipe(
        Effect.mapError((error) => failed(`Creating bucket ${bucket}`)(error.cause)),
      );
    }),
    put: Effect.fn("StorageUtility.put")(function* (key: string, object: StoredObject) {
      yield* send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: object.bytes,
          ContentType: object.contentType,
        }),
      ).pipe(Effect.mapError((error) => failed(`Storing ${key}`)(error.cause)));
    }),
    get: Effect.fn("StorageUtility.get")(function* (key: string) {
      const found = yield* send(new GetObjectCommand({ Bucket: bucket, Key: key })).pipe(
        Effect.map(Option.some),
        Effect.catch((error) =>
          isMissing(error.cause)
            ? Effect.succeed(Option.none())
            : Effect.fail(failed(`Reading ${key}`)(error.cause)),
        ),
      );
      if (Option.isNone(found)) return Option.none();
      const output = found.value as {
        readonly ContentType?: string;
        readonly Body?: { transformToByteArray(): Promise<Uint8Array> };
      };
      const bytes = output.Body
        ? yield* Effect.tryPromise({
            try: () => output.Body!.transformToByteArray(),
            catch: failed(`Reading ${key}`),
          })
        : new Uint8Array();
      return Option.some(
        new StoredObject({
          contentType: output.ContentType ?? "application/octet-stream",
          bytes,
        }),
      );
    }),
  };
};

/**
 * `StorageUtility` over the S3 API: Garage in the cluster, Garage in a container under Aspire
 * locally. Configured by S3_ENDPOINT, S3_REGION (default `garage`), S3_ACCESS_KEY_ID,
 * S3_SECRET_ACCESS_KEY and S3_BUCKET.
 */
export const StorageUtilityS3 = Utility.layer(
  StorageUtility,
  Effect.gen(function* () {
    const endpoint = yield* Config.String("S3_ENDPOINT");
    const region = yield* Config.String("S3_REGION").pipe(Config.withDefault("garage"));
    const accessKeyId = yield* Config.String("S3_ACCESS_KEY_ID");
    const secretAccessKey = yield* Config.Redacted("S3_SECRET_ACCESS_KEY");
    const bucket = yield* Config.String("S3_BUCKET");
    const client = new S3Client({
      endpoint,
      region,
      forcePathStyle: true,
      credentials: { accessKeyId, secretAccessKey: Redacted.value(secretAccessKey) },
    });
    return makeStorage(client, bucket);
  }),
);
