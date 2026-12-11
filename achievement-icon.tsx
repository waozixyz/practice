import { parseJson } from "ziran";
import iconPaths from "./content/achievement-icons.txt";

interface IconPath {
  d: string;
  filled?: true;
  cap?: "round";
  join?: "round";
}

const parsed = parseJson(iconPaths);
const icons = parsed.ok ? (parsed.value as Record<string, IconPath[]>) : {};

export function AchievementIcon(props: { source: string }) {
  const paths = icons[props.source];
  return paths === undefined ? undefined : (
    <svg width={24} height={24} viewBox="0 0 24 24" aria-hidden={true}>
      {paths.map((path) => (
        <path
          d={path.d}
          fill={path.filled ? "currentColor" : "none"}
          stroke={path.filled ? "none" : "currentColor"}
          stroke-width={2}
          stroke-linecap={path.cap ?? "butt"}
          stroke-linejoin={path.join ?? "miter"}
        />
      ))}
    </svg>
  );
}
