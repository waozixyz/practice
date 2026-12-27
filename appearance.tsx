import { signal, viewport } from "ziran";
import { Dialog, DialogBody } from "ziran/ui/dialog";
import { t } from "./locale";
import { numberSetting, setNumberSetting } from "./settings";
import { CharacterCards } from "./runners/character-cards";
import { BreathBackground } from "./runners/breath-background";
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

export function BackgroundChoices(props: { locale: number; selected: number; select: (index: number) => void }) {
  return (
    <div className="skin-backgrounds">
      {["skin_theme", "skin_starry", "skin_twilight", "skin_sunrise"].map((key, i) => (
        <button
          key={key}
          id={"skin-background-" + i}
          aria-pressed={props.selected === i}
          className={props.selected === i ? "skin-tile skin-selected" : "skin-tile"}
          onClick={() => props.select(i)}
        >
          <div className="skin-scene"><BreathBackground background={i} preview={true} /></div>
          {t(props.locale, key)}
        </button>
      ))}
    </div>
  );
}

const skyTab = signal(false);
const selection = signal(0);

export function resetSunAppearance(): void {
  skyTab.value = false;
}

export function sunBackground(): number {
  selection.value;
  return numberSetting("sun_background", 0, 0, 3);
}

export function SunAppearance(props: {
  locale: () => number;
  close: () => void;
  changeGuide?: (index: number) => void;
}) {
  const l = props.locale();
  const character = t(l, "sun_salutation_character_label");
  selection.value;
  return (
    <Dialog id="skin-dialog" open={() => true} label={() => t(l, "skin_looks")}
      closeLabel={() => t(l, "close_button")} scrollable={true}
      width={() => Math.min(460, viewport().width - 16)}
      onCancel={props.close}>
      <h2>{t(l, "skin_looks")}</h2>
      <div className="skin-tabs">
        <button id="sun-guide" className={skyTab.value ? "mui-text" : "mui-tonal"}
          aria-pressed={!skyTab.value} onClick={() => { skyTab.value = false; }}>{character}</button>
        <button id="skin_background" className={skyTab.value ? "mui-tonal" : "mui-text"}
          aria-pressed={skyTab.value} onClick={() => { skyTab.value = true; }}>{t(l, "skin_background")}</button>
      </div>
      <DialogBody>
        {skyTab.value ? (
          <BackgroundChoices locale={l} selected={sunBackground()} select={(index) => {
            setNumberSetting("sun_background", index, 0, 3);
            selection.value++;
          }} />
        ) : (
          <CharacterCards id="custom-sun_character" wardrobe="salutation" label={character}
            options={[t(l, "sun_salutation_character_woman"), t(l, "sun_salutation_character_man")]}
            selected={numberSetting("sun_character", 0, 0, 1)}
            onSelect={(index) => {
              if (props.changeGuide) props.changeGuide(index);
              else setNumberSetting("sun_character", index, 0, 1);
              selection.value++;
            }} />
        )}
      </DialogBody>
    </Dialog>
  );
}
