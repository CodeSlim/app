import { useEffect, useState } from "react";

export type ThemeMode = "auto" | "light" | "dark";
const KEY = "theme-mode";

const isNight = () => {
  const h = new Date().getHours();
  return h < 6 || h >= 18;
};

function readMode(): ThemeMode {
  try {
    const m = localStorage.getItem(KEY);
    if (m === "light" || m === "dark" || m === "auto") return m;
  } catch {
    /* ignore */
  }
  return "auto";
}

export function useThemeMode() {
  const [mode, setMode] = useState<ThemeMode>(readMode);
  const [tick, setTick] = useState(0);

  // re-evaluate auto mode every minute so it flips at 06:00 / 18:00
  useEffect(() => {
    if (mode !== "auto") return;
    const id = window.setInterval(() => setTick((t) => t + 1), 60_000);
    return () => window.clearInterval(id);
  }, [mode]);

  const resolved: "light" | "dark" = mode === "auto" ? (isNight() ? "dark" : "light") : mode;

  useEffect(() => {
    document.documentElement.classList.toggle("dark", resolved === "dark");
    try {
      localStorage.setItem(KEY, mode);
    } catch {
      /* ignore */
    }
  }, [mode, resolved, tick]);

  return { mode, setMode, resolved };
}
