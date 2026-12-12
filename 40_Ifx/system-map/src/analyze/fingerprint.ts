import { createHash } from "node:crypto";

/**
 * A short hash of some code, with whitespace collapsed so reformatting alone doesn't count as a
 * change. Two versions of an item are the same when their fingerprints are.
 */
export const fingerprint = (...texts: ReadonlyArray<string>): string =>
  createHash("sha1")
    .update(texts.map((text) => text.replace(/\s+/g, " ").trim()).join("\n"))
    .digest("hex")
    .slice(0, 12);
