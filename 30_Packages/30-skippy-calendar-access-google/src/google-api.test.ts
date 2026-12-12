import { expect, test } from "vite-plus/test";
import { refusalReason } from "./google-api";

test("a refusal names Google's reason", () => {
  const disabled = JSON.stringify({
    error: {
      code: 403,
      message: "Google Calendar API has not been used in project 123 before or it is disabled.",
      status: "PERMISSION_DENIED",
      details: [
        { "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason: "SERVICE_DISABLED" },
      ],
    },
  });
  expect(refusalReason(disabled)).toBe(
    "SERVICE_DISABLED: Google Calendar API has not been used in project 123 before or it is disabled.",
  );
  const scopes = JSON.stringify({
    error: {
      code: 403,
      message: "Insufficient Permission",
      errors: [{ reason: "insufficientPermissions" }],
    },
  });
  expect(refusalReason(scopes)).toBe("insufficientPermissions: Insufficient Permission");
  expect(refusalReason("<html>nope</html>")).toBe("");
});
