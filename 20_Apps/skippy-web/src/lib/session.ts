import { useMemo } from "react";
import { decode } from "@/lib/wire";
import { SessionView } from "@/server/functions";

/**
 * The members, and the one this browser picked. Loaders return the JSON the server function gave
 * (TanStack serializes loader data for hydration, and can't serialize classes or DateTimes); the
 * component decodes it.
 */
export const useSession = (json: unknown) => useMemo(() => decode(SessionView, json), [json]);

/** Whether the session's JSON has a picked member, without decoding it. */
export const hasMember = (json: unknown) =>
  typeof json === "object" && json !== null && "member" in json && json.member !== undefined;
