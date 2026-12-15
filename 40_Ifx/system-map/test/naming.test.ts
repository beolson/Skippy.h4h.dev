import { expect, test } from "vite-plus/test";
import { serviceKey, serviceNaming } from "../src/naming";

test("a manager's key names its module, and the service within it", () => {
  expect(
    serviceNaming("@h4hkit/skippy-account-manager-contract/account-manager/members", "manager"),
  ).toEqual({
    name: "account-manager/members",
    module: "account-manager",
  });
  // A module of one service.
  expect(
    serviceNaming("@h4hkit/skippy-startup-manager-contract/startup-manager", "manager"),
  ).toEqual({
    name: "startup-manager",
    module: "startup-manager",
  });
  expect(
    serviceNaming(
      "@h4hkit/skippy-calendar-access-contract/calendar-access/events",
      "resource-access",
    ),
  ).toEqual({ name: "calendar-access/events", module: "calendar-access" });
  expect(serviceNaming("@h4hkit/skippy-queue-utility-contract/queue-utility", "utility")).toEqual({
    name: "queue-utility",
  });
});

test("a design's new service takes its key from its package and class", () => {
  expect(serviceKey("pkg", "AccountManagerMembers", "manager")).toBe("pkg/account-manager/members");
  expect(serviceKey("pkg", "ReceiptManager", "manager")).toBe("pkg/receipt-manager");
  expect(serviceKey("pkg", "FormattingEngine", "engine")).toBe("pkg/formatting-engine");
  expect(serviceKey("pkg", "CalendarAccessEvents", "resource-access")).toBe(
    "pkg/calendar-access/events",
  );
});
