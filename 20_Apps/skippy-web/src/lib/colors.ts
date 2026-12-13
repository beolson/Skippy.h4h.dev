import type { MemberColor } from "@h4hkit/skippy-account-manager-contract";

/**
 * How each palette color looks. Members store the name; this is the only place it becomes a
 * color, so the palette can be restyled (or given a dark-mode variant) without touching data.
 */
export const memberColors: Record<MemberColor, { readonly label: string; readonly hex: string }> = {
  tomato: { label: "Tomato", hex: "#e5484d" },
  orange: { label: "Orange", hex: "#f76b15" },
  amber: { label: "Amber", hex: "#ffb224" },
  lime: { label: "Lime", hex: "#99d52a" },
  green: { label: "Green", hex: "#30a46c" },
  teal: { label: "Teal", hex: "#12a594" },
  sky: { label: "Sky", hex: "#68ddfd" },
  blue: { label: "Blue", hex: "#0090ff" },
  indigo: { label: "Indigo", hex: "#3e63dd" },
  violet: { label: "Violet", hex: "#6e56cf" },
  pink: { label: "Pink", hex: "#d6409f" },
  slate: { label: "Slate", hex: "#8b8d98" },
};

export const colorHex = (color: MemberColor | undefined) =>
  color ? memberColors[color].hex : memberColors.slate.hex;

/**
 * The left edge of an event's chip: its member's color, or a stripe of each member's when several
 * are tagged.
 */
export const edgeStyle = (colors: ReadonlyArray<MemberColor>) => {
  const hexes = colors.length === 0 ? [memberColors.slate.hex] : colors.map(colorHex);
  const step = 100 / hexes.length;
  return {
    borderLeftWidth: 4,
    borderLeftStyle: "solid",
    borderImage:
      hexes.length === 1
        ? undefined
        : `linear-gradient(to bottom, ${hexes
            .map((hex, i) => `${hex} ${i * step}%, ${hex} ${(i + 1) * step}%`)
            .join(", ")}) 1`,
    borderLeftColor: hexes[0],
  } as const;
};
