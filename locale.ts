import { createI18n } from "ziran/i18n/i18n";
import { languageCodes } from "ziran/i18n/languages";

// One catalog per language code, following the Entity language list. The
// original Practice shipped ten translations; they sit at their language
// positions and the English catalog covers the codes without one yet.
import catalogEn from "./i18n/en.txt";
import catalogDe from "./i18n/de.txt";
import catalogEs from "./i18n/es.txt";
import catalogCs from "./i18n/cs.txt";
import catalogFr from "./i18n/fr.txt";
import catalogPt from "./i18n/pt.txt";
import catalogRu from "./i18n/ru.txt";
import catalogJa from "./i18n/ja.txt";
import catalogKo from "./i18n/ko.txt";
import catalogZh from "./i18n/zh.txt";
import catalogId from "./i18n/id.txt";
import catalogIt from "./i18n/it.txt";

const translated: Record<string, string> = {
  en: catalogEn,
  de: catalogDe,
  es: catalogEs,
  cs: catalogCs,
  fr: catalogFr,
  pt: catalogPt,
  ru: catalogRu,
  ja: catalogJa,
  ko: catalogKo,
  zh: catalogZh,
  // The first entry wins, so untranslated keys keep their English text.
  id: catalogId + catalogEn,
  it: catalogIt + catalogEn
};

export const t = createI18n(languageCodes.map((code) => translated[code] ?? catalogEn));
