import { useCallback, useEffect, useRef, useState } from "react";
import { THEMES } from "../data/themes";

const SWAP_DELAY = 420;

export function useThemeRotation(interval = 10000) {
  const [theme, setTheme] = useState(THEMES[0]);
  const [wipe, setWipe] = useState({ token: 0, rgb: THEMES[0].rgb });
  const index = useRef(0);
  const timer = useRef(0);

  const show = useCallback((nextIndex) => {
    const next = THEMES[nextIndex];
    setWipe((current) => ({ token: current.token + 1, rgb: next.rgb }));
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setTheme(next), SWAP_DELAY);
  }, []);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return undefined;

    const id = window.setInterval(() => {
      index.current = (index.current + 1) % THEMES.length;
      show(index.current);
    }, interval);

    return () => window.clearInterval(id);
  }, [interval, show]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--accent", theme.hex);
    root.style.setProperty("--accent-rgb", theme.rgb);
    root.style.setProperty("--accent-deep", theme.deep);
    root.classList.toggle("light-theme", theme.hex === "#ffffff");
  }, [theme]);

  return { theme, wipe };
}
