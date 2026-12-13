import type { AchievementApp } from "waozi/entity/profile";
import { AchievementIcon } from "./achievement-icon";
import { t } from "./locale";

export function practiceAchievementApp(read: AchievementApp["read"]): AchievementApp {
  return {
    id: "practice",
    compact: true,
    label: (locale) => t(locale, "tab_practice"),
    read,
    icon: (source) => AchievementIcon({ source })
  };
}
