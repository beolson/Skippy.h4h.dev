import {
  CreateBucketCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import { StoredObject } from "@h4hkit/skippy-storage-utility-contract";
import { Effect, Option } from "effect";
import { expect, test } from "vite-plus/test";
import { makeStorage, reasonOf, type Sender } from "./storage-utility-s3";

/** A bucket in memory, answering as S3 does. */
const fakeS3 = (options: { bucketExists: boolean; refuse?: boolean }) => {
  const objects = new Map<string, { body: Uint8Array; type: string }>();
  const sent: Array<string> = [];
  const fail = (name: string, status: number) =>
    Promise.reject(
      Object.assign(new Error(name === "AccessDenied" ? "Access Denied" : name), {
        name,
        $metadata: { httpStatusCode: status },
      }),
    );
  const sender: Sender = {
    send: (command) => {
      sent.push((command as object).constructor.name);
      if (options.refuse) return fail("AccessDenied", 403);
      if (command instanceof HeadBucketCommand)
        return options.bucketExists ? Promise.resolve({}) : fail("NotFound", 404);
      if (command instanceof CreateBucketCommand) {
        options.bucketExists = true;
        return Promise.resolve({});
      }
      if (command instanceof PutObjectCommand) {
        objects.set(command.input.Key!, {
          body: command.input.Body as Uint8Array,
          type: command.input.ContentType!,
        });
        return Promise.resolve({});
      }
      if (command instanceof GetObjectCommand) {
        const found = objects.get(command.input.Key!);
        return found
          ? Promise.resolve({
              ContentType: found.type,
              Body: { transformToByteArray: () => Promise.resolve(found.body) },
            })
          : fail("NoSuchKey", 404);
      }
      return Promise.reject(new Error("unexpected command"));
    },
  };
  return { sender, sent };
};

test("migrate creates a missing bucket, and leaves one that exists", async () => {
  const missing = fakeS3({ bucketExists: false });
  await Effect.runPromise(makeStorage(missing.sender, "b").migrate());
  expect(missing.sent).toEqual(["HeadBucketCommand", "CreateBucketCommand"]);
  const present = fakeS3({ bucketExists: true });
  await Effect.runPromise(makeStorage(present.sender, "b").migrate());
  expect(present.sent).toEqual(["HeadBucketCommand"]);
});

test("puts and gets an object; a missing key is none", async () => {
  const s3 = fakeS3({ bucketExists: true });
  const storage = makeStorage(s3.sender, "b");
  const bytes = new Uint8Array([1, 2, 3]);
  await Effect.runPromise(storage.put("k", new StoredObject({ contentType: "image/png", bytes })));
  const found = await Effect.runPromise(storage.get("k"));
  expect(Option.getOrThrow(found)).toMatchObject({ contentType: "image/png", bytes });
  expect(Option.isNone(await Effect.runPromise(storage.get("other")))).toBe(true);
});

test("a refusal keeps the store's reason", async () => {
  const storage = makeStorage(fakeS3({ bucketExists: true, refuse: true }).sender, "b");
  const error = await Effect.runPromise(Effect.flip(storage.get("k")));
  expect(error.message).toBe("Reading k failed: AccessDenied (HTTP 403): Access Denied");
  expect(reasonOf(new Error("boom"))).toBe("error: boom");
});
