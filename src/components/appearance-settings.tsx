"use client";

import {
  daisyThemeNames,
  usePreferences,
  type DaisyThemeName,
  type DensityPreference,
  type ThemePreference,
} from "@/components/preferences-provider";

const themeMetadata: Record<
  DaisyThemeName,
  { label: string; description: string }
> = {
  "iluminar-light": {
    label: "Iluminar Light",
    description: "Pale mint surfaces with deep indigo type.",
  },
  "iluminar-dark": {
    label: "Iluminar Dark",
    description: "Deep indigo surfaces with sage accents.",
  },
  "editorial-paper": {
    label: "Editorial Paper",
    description: "Warm paper tones for long-form reading.",
  },
  "coastal-sage": {
    label: "Coastal Sage",
    description: "Soft sage greens with slate accents.",
  },
  "ocean-slate": {
    label: "Ocean Slate",
    description: "Cool blue-gray surfaces for low-light reading.",
  },
  "midnight-indigo": {
    label: "Midnight Indigo",
    description: "Near-black indigo with high-contrast type.",
  },
};

const themeChoices: {
  value: ThemePreference;
  label: string;
  description: string;
  previewTheme: DaisyThemeName;
}[] = [
  {
    value: "system",
    label: "System",
    description: "Follow your device's light or dark appearance.",
    previewTheme: "iluminar-light",
  },
  ...daisyThemeNames.map((value) => ({
    value,
    ...themeMetadata[value],
    previewTheme: value,
  })),
];

const densityChoices: {
  value: DensityPreference;
  label: string;
  description: string;
}[] = [
  {
    value: "compact",
    label: "Compact",
    description: "Tighter spacing for more information on screen.",
  },
  {
    value: "comfortable",
    label: "Comfortable",
    description: "Balanced spacing for everyday reading.",
  },
  {
    value: "spacious",
    label: "Spacious",
    description: "More breathing room between content and controls.",
  },
];

export function AppearanceSettings() {
  const { theme, density, setTheme, setDensity } = usePreferences();

  return (
    <div className="settings-layout">
      <section className="settings-card card bg-base-100">
        <div className="card-body">
          <fieldset className="settings-section">
            <legend>Color theme</legend>
            <p className="settings-description">
              Choose a theme or follow your operating system. The header button
              switches to the opposite light or dark Iluminar theme. Swatches
              preview each palette&apos;s primary, secondary, accent, and
              neutral colors.
            </p>
            <div className="settings-choice-grid">
              {themeChoices.map((choice) => (
                <label
                  className={`settings-choice card bg-base-100${theme === choice.value ? " settings-choice-selected" : ""}`}
                  key={choice.value}
                >
                  <input
                    className="radio radio-primary"
                    type="radio"
                    name="theme"
                    value={choice.value}
                    checked={theme === choice.value}
                    onChange={() => setTheme(choice.value)}
                  />
                  <span className="settings-choice-copy">
                    <strong>{choice.label}</strong>
                    <span>{choice.description}</span>
                    <span
                      className="theme-preview"
                      data-theme={choice.previewTheme}
                      aria-hidden="true"
                    >
                      <span className="theme-swatch bg-primary" />
                      <span className="theme-swatch bg-secondary" />
                      <span className="theme-swatch bg-accent" />
                      <span className="theme-swatch bg-neutral" />
                      <span className="badge badge-primary">Aa</span>
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className="settings-section">
            <legend>Content density</legend>
            <p className="settings-description">
              Adjust spacing across cards, tables, and page sections.
            </p>
            <div className="settings-choice-grid">
              {densityChoices.map((choice) => (
                <label
                  className={`settings-choice card bg-base-100${density === choice.value ? " settings-choice-selected" : ""}`}
                  key={choice.value}
                >
                  <input
                    className="radio radio-primary"
                    type="radio"
                    name="density"
                    value={choice.value}
                    checked={density === choice.value}
                    onChange={() => setDensity(choice.value)}
                  />
                  <span className="settings-choice-copy">
                    <strong>{choice.label}</strong>
                    <span>{choice.description}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="settings-footer">
            <p role="status">
              Appearance preferences are saved in this browser.
            </p>
            <button
              className="btn btn-outline btn-sm"
              type="button"
              onClick={() => {
                setTheme("system");
                setDensity("comfortable");
              }}
            >
              Reset appearance
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
