import { createI18n } from "ziran/i18n/i18n";
import { languageCodes } from "ziran/i18n/languages";
import cs from "./workout_text/cs.txt";
import de from "./workout_text/de.txt";
import en from "./workout_text/en.txt";
import es from "./workout_text/es.txt";
import fr from "./workout_text/fr.txt";
import ja from "./workout_text/ja.txt";
import ko from "./workout_text/ko.txt";
import pt from "./workout_text/pt.txt";
import ru from "./workout_text/ru.txt";
import zh from "./workout_text/zh.txt";

const catalogs: Record<string, string> = { cs, de, en, es, fr, ja, ko, pt, ru, zh };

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

export const workoutText = createI18n(
  languageCodes.map((code) => catalogs[code] ?? en)
);
