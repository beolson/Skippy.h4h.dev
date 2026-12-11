import { useId } from "react";

/** One drawing per dinner, in the same order as `days`. Themes may recolour the .a .b .c .d parts. */
const art = [
  <g key="taco">
    <path className="b" fill="#d9962a" d="M52 112C52 52 84 18 122 18s66 36 68 94z" />
    <path
      className="c"
      fill="#4f9d3a"
      d="M38 84c-2-14 10-16 10-28 12 2 12-14 24-14 4-14 18-8 24-18 10 8 18-4 30 2 10-4 16 6 26 8 4 12 14 14 18 26 8 8 6 20 10 30l-6 18H40z"
    />
    <g className="d" fill="#8d3b1d">
      <circle cx="66" cy="52" r="11" />
      <circle cx="92" cy="36" r="12" />
      <circle cx="122" cy="34" r="11" />
    </g>
    <path className="a" fill="#f7c04a" d="M12 116c0-48 34-76 76-76s76 28 76 76z" />
    <path
      className="l"
      d="M50 84q6-4 10 1M82 62q6-4 10 1M112 80q6-4 10 1M74 100q6-4 10 1M124 104q6-4 10 1"
    />
  </g>,
  <g key="takeout">
    <path className="l thick" d="M112 60L160 4M124 62L178 12" />
    <path
      className="b"
      fill="#f3c867"
      d="M62 44q4-16 16-10 4-14 18-8 8-12 20 0 14-6 18 8 12 2 10 14z"
    />
    <path className="l" d="M72 44q4-10 12-6t12-2 12 4 14 2 10 4" />
    <path className="a" fill="#fff" d="M46 44h108l-16 76H62z" />
    <path className="w" fill="#e9e3da" d="M46 44l18 18h72l18-18z" />
    <circle className="c" fill="#d62839" cx="100" cy="88" r="17" />
    <path className="l light" d="M91 92h18M94 86h12M100 78v18" />
  </g>,
  <g key="chicken">
    <ellipse className="w" fill="#fff" cx="100" cy="102" rx="94" ry="22" />
    <g className="c" fill="#4f9d3a">
      <path d="M14 98l34 10 1 5-36-9zM20 108l34 5-1 6-30-5zM154 112l32-12 2 5-30 13z" />
    </g>
    <path
      className="a"
      fill="#d98a35"
      d="M42 104C30 60 58 26 98 28c44 2 68 34 58 74-20 16-96 18-114 2z"
    />
    <path className="b" fill="#b8661f" d="M110 102c-10-30 14-48 36-38 18 10 12 32-8 38z" />
    <path className="w" fill="#fff" d="M150 70l20-18a8 8 0 1 1 8 8 8 8 0 1 1-4 8l-18 14z" />
    <path className="l" d="M62 60q12-18 32-18M70 78q6-8 14-10" />
    <g className="d" fill="#f3c867">
      <circle cx="40" cy="104" r="11" />
      <circle cx="60" cy="112" r="10" />
      <circle cx="158" cy="106" r="11" />
    </g>
  </g>,
  <g key="ziti">
    <path className="b" fill="#c8371f" d="M22 62q16-34 44-30 32-18 62 0 34-4 50 30z" />
    <g className="a" fill="#f7dc8a">
      <rect x="44" y="40" width="34" height="13" rx="4" transform="rotate(-18 44 40)" />
      <rect x="84" y="30" width="34" height="13" rx="4" transform="rotate(12 84 30)" />
      <rect x="122" y="36" width="34" height="13" rx="4" transform="rotate(28 122 36)" />
      <rect x="62" y="48" width="34" height="13" rx="4" transform="rotate(8 62 48)" />
      <rect x="108" y="54" width="34" height="13" rx="4" transform="rotate(-14 108 54)" />
    </g>
    <g className="c" fill="#4f9d3a">
      <path d="M96 26q8-12 18-6-4 10-18 6zM52 34q0-12 12-12 0 10-12 12z" />
    </g>
    <path
      className="w"
      fill="#fff"
      d="M6 60h188v14h-14l-8 34q-2 10-12 10H40q-10 0-12-10l-8-34H6z"
    />
    <path className="d" fill="#2f7bea" d="M24 84h152l-3 12H27z" />
  </g>,
  <g key="soup">
    <path
      className="l thick"
      d="M78 34q-8-9 0-17t0-15M104 34q-8-9 0-17t0-15M130 34q-8-9 0-17t0-15"
    />
    <path className="d" fill="#8d99a3" d="M150 56l34-36 8 6-32 36z" />
    <ellipse className="w" fill="#fff" cx="100" cy="58" rx="84" ry="17" />
    <ellipse className="a" fill="#f2b23a" cx="100" cy="59" rx="74" ry="12" />
    <g className="c" fill="#e2621b">
      <circle cx="70" cy="58" r="6" />
      <circle cx="104" cy="62" r="6" />
      <circle cx="132" cy="57" r="5" />
    </g>
    <path
      className="b"
      fill="#2f7bea"
      d="M16 60q84 30 168 0c0 34-26 54-52 58H68C42 114 16 94 16 60z"
    />
  </g>,
  <g key="cheese">
    <ellipse className="w" fill="#fff" cx="100" cy="110" rx="94" ry="16" />
    <path className="b" fill="#b8712b" d="M28 78h144v16q0 16-16 16H44q-16 0-16-16z" />
    <path
      className="c"
      fill="#f9b92b"
      d="M20 62h160l-8 18h-14l-6 20q-6 8-12 0l-4-20H78l-5 12q-5 7-10 0l-4-12H28z"
    />
    <path className="a" fill="#d99a4a" d="M28 64V46q0-22 22-22h100q22 0 22 22v18z" />
    <path className="l" d="M58 36l20 20M84 34l22 22M112 34l22 22M138 36l16 16" />
  </g>,
  <g key="stirfry">
    <path className="d" fill="#3a3f45" d="M146 66l50-22 4 10-48 26z" />
    <g className="a" fill="#4f9d3a">
      <path d="M52 62l-4-14a13 13 0 1 1 10-22 14 14 0 0 1 25 2 12 12 0 0 1 3 22l-4 12z" />
      <path d="M104 62l-2-10a11 11 0 1 1 8-18 12 12 0 0 1 22 2 10 10 0 0 1 2 18l-4 8z" />
    </g>
    <g className="c" fill="#d62839">
      <path d="M84 60q4-22 18-24l3 5q-11 4-12 19zM136 60q2-16 14-20l3 5q-9 4-9 15zM34 62q0-14 10-18l4 5q-6 4-6 13z" />
    </g>
    <path className="b" fill="#3a3f45" d="M14 60h142c0 36-32 58-71 58S14 96 14 60z" />
    <path className="l light" d="M32 76q10 24 36 30" />
  </g>,
];

export function Food({ day }: { day: number }) {
  const id = `f${useId().replace(/\W/g, "")}`;
  const vars = { "--dots": `url(#${id}a)`, "--dense": `url(#${id}b)` } as React.CSSProperties;
  return (
    <svg className="food" viewBox="-4 -4 208 130" style={vars} aria-hidden="true">
      <defs>
        <pattern
          id={`${id}a`}
          width="4"
          height="4"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <rect width="4" height="4" className="food-paper" />
          <circle cx="2" cy="2" r="1.2" className="food-spot" />
        </pattern>
        <pattern
          id={`${id}b`}
          width="4"
          height="4"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <rect width="4" height="4" className="food-spot" />
          <circle cx="2" cy="2" r=".85" className="food-paper" />
        </pattern>
      </defs>
      {art[day]}
    </svg>
  );
}
