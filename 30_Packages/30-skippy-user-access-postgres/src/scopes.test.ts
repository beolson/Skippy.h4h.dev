import { describe, expect, test } from "vite-plus/test";
import { featuresCovered, scopesFor } from "./scopes";

const auth = "https://www.googleapis.com/auth/";

describe("scopes", () => {
  test("Google features map to their scopes; unknown features are reported", () => {
    expect(scopesFor("google", ["calendar.read", "calendar.write", "mail.send"])).toEqual({
      scopes: [`${auth}calendar.readonly`, `${auth}calendar.events`],
      unknown: ["mail.send"],
    });
  });

  test("Apple asks for caldav, once", () => {
    expect(scopesFor("apple", ["calendar.read", "calendar.write"]).scopes).toEqual(["caldav"]);
  });

  test("a Google grant covers what its scopes cover", () => {
    expect(featuresCovered("google", [`${auth}calendar.readonly`, "openid", "email"])).toEqual([
      "calendar.read",
    ]);
    expect(featuresCovered("google", [`${auth}calendar`])).toEqual([
      "calendar.read",
      "calendar.write",
    ]);
    expect(featuresCovered("google", [`${auth}calendar.events`])).toEqual(["calendar.write"]);
    expect(featuresCovered("google", [])).toEqual([]);
  });

  test("caldav covers every feature", () => {
    expect(featuresCovered("apple", ["caldav"])).toEqual(["calendar.read", "calendar.write"]);
    expect(featuresCovered("apple", [])).toEqual([]);
  });
});
