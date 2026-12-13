import { useMemo } from "react";
import { decode } from "@/lib/wire";
import { SessionView } from "@/server/functions";

/**
 * The signed-in member, and the household's members (removed ones too, for their old tags). The
 * root route puts the JSON the server function gave in the route context (TanStack serializes it
 * for hydration, and can't serialize classes); a component decodes it.
 */
export const useSession = (json: unknown) =>
  useMemo(() => {
    const session = decode(SessionView, json);
    return {
      ...session,
      /** The members who are still in the household, for pickers and filters. */
      active: session.members.filter((each) => each.status === "active"),
    };
  }, [json]);

/** Whether the session's JSON has a signed-in member, without decoding it. */
export const hasMember = (json: unknown) =>
  typeof json === "object" && json !== null && "member" in json && json.member !== undefined;
