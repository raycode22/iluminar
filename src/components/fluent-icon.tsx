import Image from "next/image";

const iconFiles = {
  home: "home",
  stories: "news",
  sources: "building_multiple",
  landscape: "globe",
  coverage: "data_bar_vertical",
  framing: "text_quote",
  ownership: "organization",
  claims: "document_search",
  settings: "settings",
  weather_sunny: "weather_sunny",
  weather_moon: "weather_moon",
} as const;

type FluentIconName = keyof typeof iconFiles;

const fluentIconsCdn =
  "https://cdn.jsdelivr.net/npm/@fluentui/svg-icons@1.1.348/icons";

export function FluentIcon({
  name,
  className,
}: {
  name: FluentIconName;
  className?: string;
}) {
  return (
    <Image
      className={className}
      src={`${fluentIconsCdn}/${iconFiles[name]}_24_regular.svg`}
      alt=""
      aria-hidden="true"
      width={24}
      height={24}
      unoptimized
    />
  );
}
