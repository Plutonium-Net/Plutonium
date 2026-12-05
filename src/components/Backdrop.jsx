import { useEffect, useMemo, useState } from "react";

const GRID = 14;
const CELLS = GRID * GRID;

function shuffled() {
  const order = Array.from({ length: CELLS }, (_, i) => i);
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

export function Backdrop({ theme }) {
  return (
    <>
      <div
        key={theme.background}
        className="bg-wall"
        style={{ backgroundImage: `url("${theme.background}")` }}
        aria-hidden="true"
      />
      <div className="bg-tint" aria-hidden="true" />
    </>
  );
}

export function PixelWipe({ wipe }) {
  const [active, setActive] = useState(false);
  const order = useMemo(shuffled, [wipe.token]);

  useEffect(() => {
    if (!wipe.token) return undefined;
    setActive(true);
    const hide = window.setTimeout(() => setActive(false), 900);
    return () => window.clearTimeout(hide);
  }, [wipe.token]);

  if (!wipe.token) return null;

  return (
    <div
      className="pixel-wipe"
      style={{ "--wipe-color": `rgba(${wipe.rgb}, var(--wipe-alpha))` }}
      aria-hidden="true"
    >
      {order.map((cell, i) => (
        <span
          key={cell}
          className={`pixel${active ? " on" : ""}`}
          style={{ "--d": `${i * 2}ms` }}
        />
      ))}
    </div>
  );
}
