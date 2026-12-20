"use client";

import {
  createContext,
  useContext,
  useEffect,
  useSyncExternalStore,
} from "react";

export const daisyThemeNames = [
  "iluminar-light",
  "iluminar-dark",
  "editorial-paper",
  "coastal-sage",
  "ocean-slate",
  "midnight-indigo",
] as const;

const darkDaisyThemeNames = new Set<string>([
  "iluminar-dark",
  "ocean-slate",
  "midnight-indigo",
]);

export type DaisyThemeName = (typeof daisyThemeNames)[number];
export type ThemePreference = "system" | DaisyThemeName;
export type DensityPreference = "compact" | "comfortable" | "spacious";
export type ResolvedTheme = DaisyThemeName;

export function isDaisyThemeName(
  value: string | null,
): value is DaisyThemeName {
  return (
    value !== null && daisyThemeNames.some((themeName) => themeName === value)
  );
}

export function isDarkDaisyTheme(theme: DaisyThemeName): boolean {
  return darkDaisyThemeNames.has(theme);
}

type PreferencesContextValue = {
  theme: ThemePreference;
  resolvedTheme: ResolvedTheme;
  density: DensityPreference;
  setTheme: (theme: ThemePreference) => void;
  setDensity: (density: DensityPreference) => void;
};

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

function subscribeToPreferenceChanges(onStoreChange: () => void) {
  window.addEventListener("storage", onStoreChange);
  window.addEventListener("iluminar-preferences-change", onStoreChange);
  return () => {
    window.removeEventListener("storage", onStoreChange);
    window.removeEventListener("iluminar-preferences-change", onStoreChange);
  };
}

function getThemeSnapshot(): ThemePreference {
  const savedTheme = window.localStorage.getItem("iluminar-theme");
  return savedTheme === "system" || isDaisyThemeName(savedTheme)
    ? savedTheme
    : "system";
}

function getThemeServerSnapshot(): ThemePreference {
  return "system";
}

function getDensitySnapshot(): DensityPreference {
  const savedDensity = window.localStorage.getItem("iluminar-density");
  return savedDensity === "compact" ||
    savedDensity === "comfortable" ||
    savedDensity === "spacious"
    ? savedDensity
    : "comfortable";
}

function getDensityServerSnapshot(): DensityPreference {
  return "comfortable";
}

function subscribeToColorScheme(onStoreChange: () => void) {
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  media.addEventListener("change", onStoreChange);
  return () => media.removeEventListener("change", onStoreChange);
}

function getPrefersDarkSnapshot() {
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function getPrefersDarkServerSnapshot() {
  return false;
}

export function PreferencesProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const theme = useSyncExternalStore(
    subscribeToPreferenceChanges,
    getThemeSnapshot,
    getThemeServerSnapshot,
  );
  const density = useSyncExternalStore(
    subscribeToPreferenceChanges,
    getDensitySnapshot,
    getDensityServerSnapshot,
  );
  const prefersDark = useSyncExternalStore(
    subscribeToColorScheme,
    getPrefersDarkSnapshot,
    getPrefersDarkServerSnapshot,
  );
  const resolvedTheme: ResolvedTheme =
    theme === "system"
      ? prefersDark
        ? "iluminar-dark"
        : "iluminar-light"
      : theme;

  useEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme;
    document.documentElement.dataset.density = density;
  }, [density, resolvedTheme]);

  const setTheme = (value: ThemePreference) => {
    localStorage.setItem("iluminar-theme", value);
    window.dispatchEvent(new Event("iluminar-preferences-change"));
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const nextTheme =
      value === "system"
        ? media.matches
          ? "iluminar-dark"
          : "iluminar-light"
        : value;
    document.documentElement.dataset.theme = nextTheme;
  };

  const setDensity = (value: DensityPreference) => {
    localStorage.setItem("iluminar-density", value);
    window.dispatchEvent(new Event("iluminar-preferences-change"));
    document.documentElement.dataset.density = value;
  };

  return (
    <PreferencesContext.Provider
      value={{ theme, resolvedTheme, density, setTheme, setDensity }}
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
