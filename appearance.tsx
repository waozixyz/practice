import { BannerChoices } from "./banner-choice";
import { signal, viewport } from "ziran";
import { Dialog, DialogBody } from "ziran/ui/dialog";
import { t } from "./locale";
import { numberSetting, setNumberSetting } from "./settings";
import type { Wardrobe } from "./runners/figure";
import { CharacterCards } from "./runners/character-cards";
import { BreathBackground } from "./runners/breath-background";
import { FigureBackground, figureBackgroundLabels } from "./runners/figure-background";
import "./skin-shop.css";

export function PaletteIcon() {
  return (
    <svg width={25} height={25} viewBox="0 0 24 24" aria-hidden={true}>
      <path
        d="M12 2a10 10 0 1 0 0 20c2 0 2.8-1.8 1.8-3.4-1-1.6.1-3.6 2-3.6H18c2.5 0 4-1.8 4-4C22 6 17.5 2 12 2Z"
        fill="none"
        stroke="currentColor"
        stroke-width={1.7}
      />
      <circle cx={6.5} cy={12.5} r={1.7} fill="#64e5cf" />
      <circle cx={9} cy={7.5} r={1.7} fill="#89bdff" />
      <circle cx={14.5} cy={6.7} r={1.7} fill="#ffacbb" />
      <circle cx={18} cy={10.5} r={1.7} fill="#ffce73" />
    </svg>
  );
}

export function BackgroundChoices(props: { figure?: boolean; locale: number; selected: number; select: (index: number) => void }) {
  const labels = props.figure ? figureBackgroundLabels : ["skin_theme", "skin_night_sky", "skin_twilight", "skin_sunrise"];
  return (
    <div className={props.figure ? "skin-backgrounds figure-places" : "skin-backgrounds"}>
      {labels.map((key, i) => (
        <button
          key={key}
          id={"skin-background-" + i}
          aria-pressed={props.selected === i}
          className={props.selected === i ? "skin-tile skin-selected" : "skin-tile"}
          onClick={() => props.select(i)}
        >
          <div className="skin-scene">
            {props.figure ? <FigureBackground background={i} preview /> : <BreathBackground background={i} preview />}
          </div>
          {t(props.locale, key)}
        </button>
      ))}
    </div>
  );
}

const appearanceTab = signal("guide");
const selection = signal(0);

export function resetFigureAppearance(): void {
  appearanceTab.value = "guide";
}

export function figureWardrobe(key: string): Wardrobe | undefined {
  if (key === "sunsalutation") return "salutation";
  if (key === "taichi") return "taichi";
  if (key === "workout") return "workout";
  return undefined;
}

function prefix(wardrobe: Wardrobe): string {
  return wardrobe === "salutation" ? "sun" : wardrobe;
}

export function figureCharacter(wardrobe: Wardrobe): number {
  selection.value;
  return numberSetting(prefix(wardrobe) + "_character", 0, 0, 1);
}

export function figureBackground(wardrobe: Wardrobe): number {
  selection.value;
  return numberSetting(prefix(wardrobe) + "_background", 0, 0, 3);
}

export function FigureAppearance(props: {
  wardrobe: Wardrobe;
  locale: () => number;
  close: () => void;
  card?: string;
  changeGuide?: (index: number) => void;
}) {
  const l = props.locale();
  const wardrobe = props.wardrobe;
  const key = prefix(wardrobe);
  const character = t(l, wardrobe === "taichi" ? "tai_chi_character_label" : "sun_salutation_character_label");
  const options = wardrobe === "taichi"
    ? [t(l, "tai_chi_text_eb9b2fda"), t(l, "tai_chi_text_467b4722")]
    : [t(l, "sun_salutation_character_woman"), t(l, "sun_salutation_character_man")];
  selection.value;
  return (
    <Dialog id="skin-dialog" open={() => true} label={() => t(l, "skin_looks")}
      closeLabel={() => t(l, "close_button")} scrollable={true}
      width={() => Math.min(460, viewport().width - 16)}
      onCancel={props.close}>
      <h2>{t(l, "skin_looks")}</h2>
      <div className="skin-tabs">
        {(props.card ? ["guide", "skin_background", "skin_banner"] : ["guide", "skin_background"]).map(tab => (
          <button key={tab} id={tab === "guide" ? key + "-guide" : tab}
            className={appearanceTab.value === tab ? "mui-tonal" : "mui-text"}
            aria-pressed={appearanceTab.value === tab} onClick={() => { appearanceTab.value = tab; }}>
            {tab === "guide" ? character : t(l, tab)}
          </button>
        ))}
      </div>
      <DialogBody>
        {props.card && appearanceTab.value === "skin_banner" ? (
          <BannerChoices card={props.card} locale={l} />
        ) : appearanceTab.value === "skin_background" ? (
          <BackgroundChoices figure locale={l} selected={figureBackground(wardrobe)} select={(index) => {
            setNumberSetting(key + "_background", index, 0, 3);
            selection.value++;
          }} />
        ) : (
          <CharacterCards id={"custom-" + key + "_character"} wardrobe={wardrobe} label={character}
            options={options} background={figureBackground(wardrobe)}
            selected={figureCharacter(wardrobe)}
            onSelect={(index) => {
              setNumberSetting(key + "_character", index, 0, 1);
              if (props.changeGuide) props.changeGuide(index);
              selection.value++;
            }} />
        )}
      </DialogBody>
    </Dialog>
  );
}
