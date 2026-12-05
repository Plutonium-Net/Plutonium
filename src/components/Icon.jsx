/*
 * Line icons in the style of the Plutonium branch's quick-apps dock: 24px grid,
 * no fill, 1.6 stroke, round caps and joins, drawn in currentColor.
 */

const PATHS = {
  window: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <path d="M3 9h18" />
      <path d="M6.4 6.5h.01M9.4 6.5h.01" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3 4 6v6.5c0 4.5 3.4 8 8 9.5 4.6-1.5 8-4.9 8-9.5V6Z" />
      <path d="m9 12 2.2 2.2L15.5 10" />
    </>
  ),
  display: (
    <>
      <rect x="2.5" y="3.5" width="19" height="8" rx="2" />
      <rect x="2.5" y="14.5" width="19" height="6.5" rx="2" />
      <path d="M6 6.2h.01M6 16.8h.01" />
    </>
  ),
  gamepad: (
    <>
      <line x1="6" x2="10" y1="11" y2="11" />
      <line x1="8" x2="8" y1="9" y2="13" />
      <line x1="15" x2="15.01" y1="12" y2="12" />
      <line x1="18" x2="18.01" y1="10" y2="10" />
      <path d="M17.32 5H6.68a4 4 0 0 0-3.98 3.59c-.01.05-.01.1-.02.15C2.6 9.42 2 14.46 2 16a3 3 0 0 0 3 3c1 0 1.5-.5 2-1l1.41-1.41A2 2 0 0 1 9.83 16h4.34a2 2 0 0 1 1.42.59L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3c0-1.54-.6-6.58-.68-7.26a4 4 0 0 0-4-3.74Z" />
    </>
  ),
  dice: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="4.5" />
      <path d="M8.5 8.5h.01M15.5 15.5h.01M15.5 8.5h.01M8.5 15.5h.01" />
    </>
  ),
  cloud: (
    <>
      <path d="M7 18a4.5 4.5 0 0 1-.45-8.97A6 6 0 0 1 18.2 9.4 3.8 3.8 0 0 1 17.5 18" />
      <path d="M10.4 11.6 14.8 13.8 10.4 16z" />
    </>
  ),
  cube: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="4.5" />
      <path d="M5 9.5h2V8h2v1.5h2V8h2v1.5h2V8h2v1.5h2V8h2" />
      <rect x="8.4" y="12.6" width="2.4" height="2.4" rx="0.6" />
      <rect x="13.2" y="12.6" width="2.4" height="2.4" rx="0.6" />
      <rect x="10.8" y="16" width="2.4" height="2.4" rx="0.6" />
    </>
  ),
  film: (
    <>
      <rect x="3" y="4.5" width="18" height="15" rx="3" />
      <path d="M7.5 4.5v15M16.5 4.5v15M3 9.5h4.5M3 14.5h4.5M16.5 9.5H21M16.5 14.5H21" />
    </>
  ),
  radio: (
    <>
      <rect x="2.5" y="7.5" width="19" height="12.5" rx="2.5" />
      <path d="m7 7.5 8.7-4.3" />
      <circle cx="8" cy="13.8" r="2.6" />
      <path d="M13.6 11.6h4.4M13.6 14h4.4M13.6 16.4h4.4" />
    </>
  ),
  sparkles: (
    <>
      <path d="M12 3 10.1 8.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z" />
      <path d="M5 3v4M19 17v4M3 5h4M17 19h4" />
    </>
  ),
  clapper: (
    <>
      <rect x="3" y="9" width="18" height="11" rx="2.5" />
      <path d="M3 9h18" />
      <path d="m6.5 9 2.6-4.4M11.4 9l2.6-4.4M16.3 9 18.9 4.6" />
    </>
  ),
  chat: (
    <>
      <path d="M20.5 11.6a8.5 8.5 0 0 1-8.5 8.5 8.9 8.9 0 0 1-3.8-.85L4 21l1.75-4.2A8.5 8.5 0 1 1 20.5 11.6Z" />
      <path d="M9.2 11.2h5.6M9.2 14.2h3.4" />
    </>
  ),
  transfer: (
    <>
      <path d="M17 3v18" />
      <path d="m13 17 4 4 4-4" />
      <path d="M7 21V3m-4 4 4-4 4 4" />
    </>
  ),
  palette: (
    <>
      <path d="M12 3a9 9 0 1 0 0 18 2 2 0 0 0 1.6-3.2 2 2 0 0 1 1.6-3.2h1.6A4.2 4.2 0 0 0 21 10.4C21 6.4 16.9 3 12 3Z" />
      <circle cx="8" cy="9.2" r="1" />
      <circle cx="12" cy="7.4" r="1" />
      <circle cx="16" cy="9.6" r="1" />
    </>
  ),
  gauge: (
    <>
      <path d="M4.4 17.5a9 9 0 1 1 15.2 0" />
      <path d="m12 13.5 4-4.2" />
      <circle cx="12" cy="14.5" r="1.5" />
    </>
  ),
  check: <path d="m4.5 12.6 5 5L19.5 6.6" />,
  launch: (
    <path d="M7 17 17 7M9 7h8v8" />
  ),
  compass: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m15.6 8.4-2.1 5.1-5.1 2.1 2.1-5.1Z" />
    </>
  ),
  github: (
    <path d="M9 20.5c-4 1.2-4-2.2-5.5-2.7M15 21v-3.4c0-1 .1-1.5-.4-2 2.6-.3 4.9-1.3 4.9-5.6a4.3 4.3 0 0 0-1.2-3 4 4 0 0 0-.1-3s-1-.3-3.3 1.2a11.4 11.4 0 0 0-5.8 0C6.7 2.7 5.7 3 5.7 3a4 4 0 0 0-.1 3 4.3 4.3 0 0 0-1.2 3c0 4.3 2.3 5.3 4.9 5.6-.4.4-.4 1-.4 2V21" />
  ),
  discord: (
    <>
      <path d="M8.6 5.6A14 14 0 0 0 5 7.2c-1.6 3-2.3 6-2.1 9a15 15 0 0 0 4.6 2l1-1.7" />
      <path d="M15.4 5.6A14 14 0 0 1 19 7.2c1.6 3 2.3 6 2.1 9a15 15 0 0 1-4.6 2l-1-1.7" />
      <path d="M8.4 13.6h.01M15.6 13.6h.01" />
    </>
  ),
  pin: (
    <>
      <path d="M12 21s7-5.6 7-11a7 7 0 1 0-14 0c0 5.4 7 11 7 11Z" />
      <circle cx="12" cy="9.8" r="2.5" />
    </>
  ),
  heart: (
    <path d="M12 20s-7.5-4.6-7.5-9.6A4.4 4.4 0 0 1 12 7.4a4.4 4.4 0 0 1 7.5 3c0 5-7.5 9.6-7.5 9.6Z" />
  ),
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m15.4 15.4 5 5" />
    </>
  ),
  sliders: (
    <>
      <path d="M4 7h9M18.5 7H20M4 17h4.5M13.5 17H20" />
      <circle cx="15.5" cy="7" r="2.2" />
      <circle cx="10.5" cy="17" r="2.2" />
    </>
  ),
  bookmark: <path d="M6 4.5A1.5 1.5 0 0 1 7.5 3h9A1.5 1.5 0 0 1 18 4.5V21l-6-4-6 4Z" />,
  fire: (
    <>
      <path d="M12 3c.6 3 3 4.2 3 7a3 3 0 0 1-6 0c0-1 .4-1.9 1-2.6C9 9.2 7 11.2 7 14a5 5 0 0 0 10 0c0-4.6-4.4-6-5-11Z" />
    </>
  ),
  puzzle: (
    <path d="M9.5 4.5a1.5 1.5 0 1 1 3 0V5H16a1 1 0 0 1 1 1v3.5h.5a1.5 1.5 0 1 1 0 3H17V16a1 1 0 0 1-1 1h-3.5v.5a1.5 1.5 0 1 1-3 0V17H6a1 1 0 0 1-1-1v-3.5h-.5a1.5 1.5 0 1 1 0-3H5V6a1 1 0 0 1 1-1h3.5Z" />
  ),
  bolt: <path d="M13 2.5 4.8 13.5H11l-1 8 8.2-11H12Z" />,
  atom: (
    <>
      <circle cx="12" cy="12" r="1.8" />
      <ellipse cx="12" cy="12" rx="9.4" ry="3.9" />
      <ellipse cx="12" cy="12" rx="9.4" ry="3.9" transform="rotate(60 12 12)" />
      <ellipse cx="12" cy="12" rx="9.4" ry="3.9" transform="rotate(120 12 12)" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5.6M12 7.6h.01" />
    </>
  ),
  shapes: (
    <>
      <path d="M4.2 13.5 7.8 6l3.6 7.5Z" />
      <circle cx="16.5" cy="8.2" r="3.4" />
      <rect x="3.6" y="15.8" width="6.6" height="4.8" rx="1.5" />
      <path d="M14.2 16.2h6.4M17.4 16.2v4.4" />
    </>
  ),
};

export default function Icon({ name, className = "" }) {
  const glyph = PATHS[name];
  if (!glyph) return null;

  return (
    <svg
      className={className ? `icon ${className}` : "icon"}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {glyph}
    </svg>
  );
}
