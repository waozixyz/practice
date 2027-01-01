import type { Catalog } from "ziran/i18n/resources";
import { createResourceI18n } from "ziran/i18n/resources";
import { languageCodes } from "ziran/i18n/languages";
import cs from "./workout_text/cs.txt?resource";
import de from "./workout_text/de.txt?resource";
import en from "./workout_text/en.txt?resource";
import es from "./workout_text/es.txt?resource";
import fr from "./workout_text/fr.txt?resource";
import ja from "./workout_text/ja.txt?resource";
import ko from "./workout_text/ko.txt?resource";
import pt from "./workout_text/pt.txt?resource";
import ru from "./workout_text/ru.txt?resource";
import zh from "./workout_text/zh.txt?resource";

const catalogs: Record<string, Catalog> = { cs, de, en, es, fr, ja, ko, pt, ru, zh };

export function workoutFormat(locale: number, key: string, values: string[]): string {
  const template = workoutText(locale, key);
  let start = 0;
  let text = "";
  for (let index = 0; index < values.length; index++) {
    const at = template.indexOf("%s", start);
    if (at < 0) {
      break;
    }
    text += template.slice(start, at) + values[index];
    start = at + 2;
  }
  return text + template.slice(start);
}

export const workoutText = createResourceI18n(
  languageCodes.map((code) => catalogs[code] ?? en)
);
