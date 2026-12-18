"use client";

import { createContext, useContext, useEffect, useState } from "react";

export type ThemePreference = "system" | "light" | "dark";
export type DensityPreference = "compact" | "comfortable" | "spacious";

type PreferencesContextValue = {
  theme: ThemePreference;
  density: DensityPreference;
  setTheme: (theme: ThemePreference) => void;
  setDensity: (density: DensityPreference) => void;
};

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

export function PreferencesProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [theme, setThemeState] = useState<ThemePreference>(() => {
    if (typeof window === "undefined") return "system";
    const savedTheme = window.localStorage.getItem("iluminar-theme");
    if (
      savedTheme === "system" ||
      savedTheme === "light" ||
      savedTheme === "dark"
    ) {
      return savedTheme;
    }
    return "system";
  });
  const [density, setDensityState] = useState<DensityPreference>(() => {
    if (typeof window === "undefined") return "comfortable";
    const savedDensity = window.localStorage.getItem("iluminar-density");
    if (
      savedDensity === "compact" ||
      savedDensity === "comfortable" ||
      savedDensity === "spacious"
    ) {
      return savedDensity;
    }
    return "comfortable";
  });

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const applyTheme = () => {
      const isDark = theme === "dark" || (theme === "system" && media.matches);
      document.documentElement.dataset.theme = isDark ? "dark" : "light";
    };
    applyTheme();
    media.addEventListener("change", applyTheme);
    return () => media.removeEventListener("change", applyTheme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.dataset.density = density;
  }, [density]);

  const setTheme = (value: ThemePreference) => {
    setThemeState(value);
    localStorage.setItem("iluminar-theme", value);
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const isDark = value === "dark" || (value === "system" && media.matches);
    document.documentElement.dataset.theme = isDark ? "dark" : "light";
  };

  const setDensity = (value: DensityPreference) => {
    setDensityState(value);
    localStorage.setItem("iluminar-density", value);
    document.documentElement.dataset.density = value;
  };

  return (
    <PreferencesContext.Provider
      value={{ theme, density, setTheme, setDensity }}
    >
      {children}
    </PreferencesContext.Provider>
  );
}

export function usePreferences() {
  const value = useContext(PreferencesContext);
  if (!value) {
    throw new Error("usePreferences must be used within PreferencesProvider");
  }
  return value;
}
