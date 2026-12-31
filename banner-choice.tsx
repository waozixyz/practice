import { signal, type Resource } from "ziran";
import { t } from "./locale";
import { readSkinSetting, saveSkinSetting, skinRevision, skinScope } from "./skins";
import bath from "./content/banners/whm-light-character.webp";
import meditation from "./content/banners/meditation-figure.webp";
import yoga from "./content/banners/sunsalutation-figure.webp";
import patterns from "./content/banners/patterns-light-character.webp";
import taiChi from "./content/banners/taichi-figure.webp";
import astral from "./content/banners/astral_projection-figure.webp";
import lunge from "./content/banners/workout-lunge.webp";
import shortWorkout from "./content/banners/workout-short-figure.webp";
import squat from "./content/banners/workout-squat.webp";

// The three workout cards share a runner but have distinct home illustrations.
export const bannerArt: Record<string, Resource> = {
  whm: bath, meditation, sunsalutation: yoga, patterns, taichi: taiChi,
  astral_projection: astral, workout: lunge, "workout-short": shortWorkout, "workout-custom": squat
};

const setting = "simple_banners_v1";
let cached: { scope: string | undefined; revision: number; cards: string[] } | undefined;
function simpleCards() {
  const scope = skinScope();
  const revision = skinRevision.value;
  if (!cached || cached.scope !== scope || cached.revision !== revision) {
    const cards = readSkinSetting(setting).split(",").filter(id => !!bannerArt[id]);
    cached = { scope, revision, cards };
  }
  return cached.cards;
}

export function simpleBanner(id: string) {
  return simpleCards().includes(id);
}

export function setSimpleBanner(id: string, simple: boolean) {
  const cards = simpleCards().filter(key => key !== id);
  if (simple) cards.push(id);
  return saveSkinSetting(setting, cards.join(","));
}

const failedCard = signal("");
export function BannerChoices(props: { card: string; locale: number }) {
  const selected = simpleBanner(props.card);
  const owner = skinScope();
  return (
    <div className="skin-stack">
      <div className="skin-banner-options">
        {[false, true].map(simple => (
          <button key={String(simple)} id={simple ? "skin-banner-simple" : "skin-banner-scene"}
            className={selected === simple ? "skin-tile skin-selected" : "skin-tile"}
            aria-pressed={selected === simple}
            onClick={() => {
              if (owner === skinScope()) failedCard.value = setSimpleBanner(props.card, simple) ? "" : props.card;
            }}>
            <div className="skin-banner-sample" aria-hidden={true}>
              {simple ? <img src={bannerArt[props.card]} alt="" /> : (
                <svg width={66} height={66} viewBox="0 0 48 48">
                  <path d="M24 3L43 14V35L24 46L5 35V14ZM5 14L24 25L43 14M24 25V46M15 9L34 19" stroke="currentColor" stroke-width={2} stroke-linejoin="round" fill="none" />
                </svg>
              )}
            </div>
            {t(props.locale, simple ? "skin_simple" : "skin_scene")}
          </button>
        ))}
      </div>
      <p className="practice-muted" when={failedCard.value === props.card}>{t(props.locale, "skin_failed")}</p>
    </div>
  );
}
