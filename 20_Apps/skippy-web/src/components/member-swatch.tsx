import type { Member } from "@h4hkit/skippy-account-manager-contract";
import { colorHex } from "@/lib/colors";

/** A dot in the member's color. */
export function MemberSwatch({ member, size = 10 }: { member: Member; size?: number }) {
  return (
    <span
      aria-hidden
      className="inline-block shrink-0 rounded-full"
      style={{ width: size, height: size, backgroundColor: colorHex(member.color) }}
    />
  );
}
