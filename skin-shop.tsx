import { signal, viewport } from "ziran";
import { today } from "ziran/time/time";
import { Slider } from "ziran/mui/slider";
import { Dialog, DialogActions, DialogBody } from "ziran/ui/dialog";
import { t } from "./locale";
import { DailyChest } from "./daily-chest";
import { BreathBackground } from "./runners/breath-background";
import { BreathCircle } from "./runners/breath-circle";
import {
  balance,
  collectStars,
  defaultLook,
  equip,
  equippedLook,
  owns,
  palettes,
  recordPurchase,
  remainingEarned,
  savedLook,
  skinScope,
  skinRevision,
  spendEarned,
  wallet,
  type SkinLook
} from "./skins";
import {
  ember,
  emberDew,
  names,
  packDew,
  packStars,
  rewards,
  starCost,
  type Wallet
} from "./skin-wallet";
import {
  buyEmber,
  buyStars,
  buyStarSkin,
  purchasedStars,
  refreshSkinDew,
  skinDewBalance,
  skinDewBusy,
  skinDewNotice,
  skinDewReady
} from "./skin-dew";
import { previewClock } from "./skin-preview";
import "./skin-shop.css";

// Locked skins stay in preview until the purchase is confirmed.
const page = signal("");
const tabs = ["skin_looks", "skin_background", "skin_timer"];
const draft = signal(defaultLook(5));
const mine = signal(false);
const paused = signal(false);
const notice = signal("");
const confirm = signal(-1); // 0..5 skin, 6..8 pack
let scope: string | undefined;
let clock: ReturnType<typeof previewClock> | undefined;
let pattern = false;
let pending: SkinLook | undefined;
let pendingScope: string | undefined;
let pendingPack = 0;
let priorBalance = 0;
let previousDay = 0;
let checkedAt = -1;
let rewardStart = -1;
let rewardRise = 1;

export function shopOpen(): boolean {
  return page.value !== "";
}
export function previewMoving(): boolean {
  return tabs.includes(page.value) && !paused.value && confirm.value < 0;
}
export function openSkins(key: string, tab = "skin_looks"): void {
  scope = skinScope();
  rewardRise = 1;
  editing.value = 0;
  pattern = key === "patterns";
  clock = previewClock(pattern);
  draft.value = equippedLook();
  paused.value = false;
  mine.value = false;
  notice.value = "";
  confirm.value = -1;
  page.value = tab;
}
export function closeSkins(): boolean {
  if (!shopOpen()) return false;
  if (confirm.value >= 0) confirm.value = -1;
  else {
    page.value = "";
    clock = undefined;
  }
  notice.value = "";
  return true;
}
function save(look: SkinLook): void {
  if (scope !== skinScope() || !equip(look)) {
    notice.value = "skin_failed";
    return;
  }
  notice.value = "";
  draft.value = look;
}
export function skinFrame(time: number, visible: boolean): boolean {
  if (!shopOpen() && !pending && !pendingPack) return false;
  if (shopOpen() && (!visible || scope !== skinScope())) {
    confirm.value = -1;
    closeSkins();
    return true;
  }
  if (pendingPack && !skinDewBusy.value) {
    if (pendingScope === skinScope() && purchasedStars.value >= priorBalance + pendingPack)
      recordPurchase(pendingPack);
    pendingPack = 0;
    return true;
  }
  if (pending && !skinDewBusy.value) {
    const look = pending;
    pending = undefined;
    if (pendingScope === skinScope() && owns(look.skin, wallet())) {
      recordPurchase(-look.skin);
      if (shopOpen() && scope === pendingScope && draft.value === look) save(look);
    }
    return true;
  }
  if (!shopOpen()) return false;
  if (rewardRise < 1) {
    if (rewardStart < 0 || time < rewardStart) rewardStart = time;
    rewardRise = Math.min(1, (time - rewardStart) / 460);
    return true;
  }
  clock?.step(time, !previewMoving());
  if (checkedAt < 0 || time < checkedAt || time - checkedAt >= 1000) {
    checkedAt = time;
    const date = today();
    if (date !== previousDay) {
      previousDay = date;
      return true;
    }
  }
  return false;
}
function claimToday(animate: boolean) {
  if (scope !== skinScope()) return;
  if (collectStars()) {
    notice.value = "";
    rewardRise = animate ? 0 : 1;
    rewardStart = -1;
  } else if (wallet().lastDay < today()) notice.value = "skin_failed";
}
function purchase() {
  const item = confirm.value;
  confirm.value = -1;
  if (item < 0 || scope !== skinScope() || skinDewBusy.value) return;
  if (item >= 6) {
    priorBalance = purchasedStars.value;
    buyStars(packStars[item - 6]);
    if (skinDewBusy.value) {
      pendingScope = scope;
      pendingPack = packStars[item - 6];
    }
    return;
  }
  const w = wallet();
  if (item !== draft.value.skin || owns(item, w)) return;
  if (item !== ember) {
    const needed = starCost[item] - remainingEarned(w);
    if (needed <= 0) {
      if (spendEarned(item)) save(draft.value);
      else notice.value = "skin_failed";
      return;
    }
    if (needed > purchasedStars.value || !skinDewReady.value) {
      notice.value = "practice_unlock_error";
      return;
    }
    buyStarSkin(item, needed);
  } else buyEmber();
  if (skinDewBusy.value) {
    pending = draft.value;
    pendingScope = scope;
  }
}
function label(l: number, key: string, n: number): string {
  return t(l, key).replace("%s", String(n));
}
function amount(l: number, n: number): string {
  return String(n) + " " + t(l, "skin_stars");
}
function dewBalance(): string {
  const units = skinDewBalance.value;
  return (units === undefined ? "—" : String(units / 1000000)) + " Dew";
}
function balances(w: Wallet): string {
  return "★ " + balance(w) + "  ·  " + dewBalance();
}
function chestIcon(size: number) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden={true}>
      <path
        d="M2 10V8a4 4 0 0 1 4-4h12a4 4 0 0 1 4 4v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2ZM2 10h8m4 0h8M6 4v16M18 4v16M10 9h4v5h-4Z"
        fill="none"
        stroke="currentColor"
        stroke-width={1.6}
        stroke-linejoin="round"
      />
    </svg>
  );
}
export function usesBreathingCircle(practice: string): boolean {
  return practice === "whm" || practice === "patterns" || practice === "meditation";
}
export function SkinButtons(props: { practice: string; locale: () => number }) {
  const l = props.locale();
  return (
    <div className="skin-tools">
      <button
        id="skin-chest"
        title={t(l, "skin_daily")}
        aria-label={t(l, "skin_daily")}
        onClick={() => openSkins(props.practice, "skin_daily")}
      >
        {chestIcon(25)}
      </button>
      {usesBreathingCircle(props.practice) ? (
        <button
          id="skin-shop"
          title={t(l, "skin_shop")}
          aria-label={t(l, "skin_shop")}
          onClick={() => openSkins(props.practice)}
        >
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
        </button>
      ) : undefined}
    </div>
  );
}
function update(patch: Partial<SkinLook>) {
  const look = { ...draft.value, ...patch };
  if (owns(look.skin, wallet())) save(look);
  else draft.value = look;
}
function choices(
  l: number,
  key: string,
  list: string[],
  value: number,
  change: (i: number) => void
) {
  return (
    <div className="skin-field">
      <strong>{t(l, "skin_" + key)}</strong>
      <div className="skin-row">
        {list.map((name, i) => (
          <button
            key={name}
            id={"skin-" + key + "-" + i}
            aria-pressed={value === i}
            className={value === i ? "mui-tonal" : "mui-text"}
            onClick={() => change(i)}
          >
            {t(l, "skin_" + name)}
          </button>
        ))}
      </div>
    </div>
  );
}
function range(
  id: string,
  title: string,
  value: number,
  low: number,
  high: number,
  change: (n: number) => void
) {
  return (
    <div className="skin-field">
      <div className="skin-between">
        <span>{title}</span>
        <strong>{String(value)}</strong>
      </div>
      <Slider
        id={"skin-" + id}
        label={() => title}
        value={() => value}
        min={low}
        max={high}
        step={1}
        onChange={(v) => change(Number(v))}
      />
    </div>
  );
}
const editing = signal(0);
function hex(n: number) {
  return "#" + n.toString(16).padStart(6, "0");
}
function custom(l: number, ring: boolean) {
  const look = draft.value;
  const value = ring ? look.ringColor : look.color;
  const rgb = value === -1 ? 0x7de3d3 : value;
  return (
    <div className="skin-field">
      <button
        id="skin-custom-color"
        className="mui-text"
        onClick={() => {
          editing.value = editing.value === 0 ? 1 : 0;
        }}
      >
        {t(l, "skin_custom") + " · " + hex(rgb)}
      </button>
      {editing.value === 1
        ? [65536, 256, 1].map((unit, i) => {
            const channel = Math.floor(rgb / unit) % 256;
            return range("rgb-" + i, ["R", "G", "B"][i], channel, 0, 255, (n) => {
              const color = rgb + (n - channel) * unit;
              if (ring) update({ ringColor: color });
              else update({ color, accent: color });
            });
          })
        : undefined}
    </div>
  );
}
function timing(l: number) {
  const a = draft.value;
  const colors = [-1, 0xffcf7a, 0xffffff];
  return (
    <div className="skin-stack">
      {choices(l, "position", ["auto", "inner", "outer"], a.placement, (placement) =>
        update({ placement })
      )}
      {choices(l, "style", ["marks", "dots", "arc", "hidden"], a.style, (style) =>
        update({ style })
      )}
      {choices(l, "center", ["count", "time"], a.center, (center) => update({ center }))}
      {choices(
        l,
        "ring_color",
        ["match", "gold", "snow"],
        colors.indexOf(a.ringColor),
        (index) => update({ ringColor: colors[index] })
      )}
      {custom(l, true)}
      {choices(l, "motion", ["linear", "soft", "still"], a.curve, (curve) => update({ curve }))}
      {range("width", t(l, "skin_width"), a.width, 1, 9, (width) => update({ width }))}
      {range("size", t(l, "skin_size") + " (%)", a.size, 60, 100, (size) => update({ size }))}
      <button
        id="skin-reset"
        className="mui-text"
        onClick={() => {
          update({ ...defaultLook(a.skin), background: a.background });
        }}
      >
        {t(l, "skin_reset")}
      </button>
    </div>
  );
}
function backgrounds(l: number) {
  const look = draft.value;
  return (
    <div className="skin-backgrounds">
      {["skin_theme", "skin_starry", "skin_twilight", "skin_sunrise"].map((key, i) => (
        <button
          key={key}
          id={"skin-background-" + i}
          aria-pressed={look.background === i}
          className={look.background === i ? "skin-tile skin-selected" : "skin-tile"}
          onClick={() => save({ ...look, background: i })}
        >
          <div className="skin-scene"><BreathBackground background={i} preview={true} /></div>
          {t(l, key)}
        </button>
      ))}
    </div>
  );
}
function looks(l: number, w: Wallet, dark: () => boolean) {
  const a = draft.value;
  const equipped = equippedLook().skin;
  return (
    <div className="skin-stack">
      <div className="skin-row">
        {["skin_all", "skin_mine"].map((key, i) => (
          <button
            id={"skin-filter-" + i}
            key={key}
            className={mine.value === (i === 1) ? "mui-tonal" : "mui-text"}
            onClick={() => {
              mine.value = i === 1;
              if (mine.value && !owns(a.skin, w)) draft.value = equippedLook();
            }}
          >
            {t(l, key)}
          </button>
        ))}
        <button
          id="skin-balance"
          className="mui-tonal"
          aria-label={amount(l, balance(w)) + " · " + dewBalance() + " · " + t(l, "skin_packs")}
          onClick={() => { page.value = "skin_stars"; }}
        >
          {balances(w) + " ＋"}
        </button>
      </div>
      <div className="skin-grid">
        {names.map((name, i) => {
          const have = owns(i, w);
          if (mine.value && !have) return undefined;
          const selected = a.skin === i;
          const look = selected ? a : savedLook(i);
          const price =
            i === equipped
              ? t(l, "skin_active")
              : have
                ? t(l, i === 0 || i === 5 ? "skin_included" : "skin_mine")
                : i === ember
                  ? String(emberDew) + " Dew"
                  : "★ " + starCost[i];
          return (
            <button
              key={name}
              id={"skin-tile-" + i}
              className={selected ? "skin-tile skin-selected" : "skin-tile"}
              aria-pressed={selected}
              onClick={() => {
                if (have) save(look);
                else {
                  draft.value = look;
                  notice.value = "";
                }
              }}
            >
              <BreathCircle
                size={68}
                look={look}
                thumbnail={true}
                dark={dark}
                radius={() => 0.95}
                ticks={() => 0}
                progress={() => 0}
              />
              <strong>{name}</strong>
              <span>{price}</span>
            </button>
          );
        })}
      </div>
      <strong>{t(l, "skin_color")}</strong>
      <div className="skin-row">
        {palettes.map((pair, i) => {
          const selected = pair[0] === a.color && pair[1] === a.accent;
          const name = i === 7 ? t(l, "skin_theme") : hex(pair[0]);
          return (
            <button
              id={"skin-palette-" + i}
              key={name}
              aria-label={name}
              title={name}
              aria-pressed={selected}
              className={selected ? "skin-swatch skin-selected" : "skin-swatch"}
              onClick={() => update({ color: pair[0], accent: pair[1] })}
            >
              <span
                style={
                  "background:" +
                  (i === 7
                    ? "var(--mui-primary-main)"
                    : "linear-gradient(135deg," + hex(pair[0]) + "," + hex(pair[1]) + ")") +
                  ";"
                }
              />
            </button>
          );
        })}
      </div>
      {custom(l, false)}
    </div>
  );
}
function reward(l: number, w: Wallet, reduced: boolean) {
  const claimed = w.lastDay >= today();
  const day = Math.max(0, w.claims - (claimed ? 1 : 0)) % 7;
  return (
    <div className="skin-reward">
      <DailyChest open={claimed} rise={rewardRise} />
      <strong>{label(l, "skin_day", day + 1)}</strong>
      <div className="skin-days">
        {rewards.map((n, i) => (
          <div key={String(i)} className={i === day ? "skin-day skin-current" : i < day ? "skin-day skin-earned" : "skin-day"}>
            <span>{i <= day ? "★" : "☆"}</span>
            <strong>{String(n)}</strong>
          </div>
        ))}
      </div>
      <button id="skin-claim" className="mui-filled" disabled={claimed} onClick={() => claimToday(!reduced)}>
        {claimed ? t(l, "skin_collected") : label(l, "skin_collect", rewards[day])}
      </button>
    </div>
  );
}
function walletView(l: number, w: Wallet) {
  return (
    <div className="skin-stack">
      <div className="skin-between">
        <strong>{t(l, "skin_balance")}</strong>
        <strong>{balances(w)}</strong>
      </div>
      <strong>{t(l, "skin_packs")}</strong>
      <div className="skin-packs">
        {packStars.map((n, i) => (
          <button
            key={String(n)}
            id={"skin-pack-" + i}
            disabled={skinDewBusy.value}
            onClick={() => {
              confirm.value = 6 + i;
            }}
          >
            <strong>{"★ " + n}</strong>
            <span>{String(packDew[i]) + " Dew"}</span>
          </button>
        ))}
      </div>
      {w.activity.length ? <strong>{t(l, "skin_activity")}</strong> : undefined}
      {w.activity.map((n, i) => (
        <div key={String(i)} className="skin-between">
          <span>
            {n > 0 ? t(l, packStars.includes(n) ? "skin_exchange" : "skin_daily") : names[-n]}
          </span>
          <strong>
            {n > 0 ? "+" + n + " ★" : n === -ember ? "−" + emberDew + " Dew" : "−" + starCost[-n] + " ★"}
          </strong>
        </div>
      ))}
    </div>
  );
}
function preview(l: number, dark: () => boolean, reduced: boolean) {
  if (!clock) return undefined;
  const look = draft.value;
  const size = Math.min(
    viewport().width >= 760 ? 286 : 172,
    Math.max(108, Math.floor(viewport().height * 0.25))
  );
  return (
    <div id="skin-preview" className="skin-preview">
      <div className="skin-scene">
        {look.background !== 0 ? (
          <BreathBackground background={look.background} preview={true} />
        ) : undefined}
        <BreathCircle
          size={size}
          textSize={44}
          look={reduced ? { ...look, curve: 2 } : look}
          radius={clock.radius}
          ticks={clock.ticks}
          progress={clock.progress}
          value={clock.value}
          seconds={clock.seconds}
          dark={() => (look.background === 0 ? dark() : look.background !== 3)}
        />
      </div>
      <div className="skin-row">
        <button
          id="skin-pause"
          className="mui-text"
          aria-label={t(l, paused.value ? "skin_play" : "skin_pause")}
          onClick={() => {
            paused.value = !paused.value;
          }}
        >
          {paused.value ? "▶" : "Ⅱ"}
        </button>
        <button
          id="skin-mode"
          className="mui-text"
          onClick={() => {
            pattern = !pattern;
            clock = previewClock(pattern);
            paused.value = false;
            skinRevision.value++;
          }}
        >
          {t(l, pattern ? "exercise_patterns" : "exercise_wim_hof")}
        </button>
      </div>
    </div>
  );
}
function authorize(l: number, w: Wallet) {
  const item = confirm.value;
  const stars = item >= 6;
  const dew = stars || item === ember;
  const cost = stars ? packDew[item - 6] : dew ? emberDew : starCost[item];
  const price = dew ? label(l, "skin_pay", cost) : label(l, "skin_spend", cost);
  const missing = !dew && balance(w) < cost;
  return (
    <Dialog
      id="skin-purchase"
      open={() => confirm.value >= 0}
      label={() => t(l, "skin_confirm")}
      width={() => Math.min(viewport().width - 24, 420)}
      onCancel={closeSkins}
      scrollable={true}
    >
      <h2>{t(l, "skin_confirm")}</h2>
      <DialogBody>
        <div className="skin-stack">
          <strong>{stars ? amount(l, packStars[item - 6]) : names[item]}</strong>
          <span>{balances(w)}</span>
          {missing ? (
            <p>{label(l, "skin_more", cost - balance(w))}</p>
          ) : !dew || stars ? (
            <p>
              {t(l, "skin_remaining") +
                " · " +
                amount(l, balance(w) + (stars ? packStars[item - 6] : -cost))}
            </p>
          ) : (
            <p>{t(l, "skin_exclusive")}</p>
          )}
        </div>
      </DialogBody>
      <DialogActions>
        <button className="mui-text" id="skin-cancel" onClick={closeSkins}>
          {t(l, "cancel_button")}
        </button>
        <button
          className="mui-filled"
          id="skin-confirm"
          disabled={skinDewBusy.value}
          onClick={() => {
            if (missing) {
              confirm.value = -1;
              page.value = "skin_stars";
            } else purchase();
          }}
        >
          {missing ? t(l, "skin_stars") : price}
        </button>
      </DialogActions>
    </Dialog>
  );
}
export function SkinShop(props: {
  locale: () => number;
  dark: () => boolean;
  reduced: boolean;
}) {
  skinRevision.value;
  const l = props.locale();
  const w = wallet();
  if (confirm.value >= 0) return authorize(l, w);
  const look = draft.value;
  const id = look.skin;
  const tab = page.value;
  const editor = tabs.includes(tab);
  const title = t(l, editor ? "skin_shop" : tab);
  const have = owns(id, w);
  const error = notice.value || (tab === "skin_stars" || (editor && !have) ? skinDewNotice.value : "");
  return (
    <Dialog
      id="skin-dialog"
      open={shopOpen}
      label={() => title}
      closeLabel={() => t(l, "close_button")}
      width={() => Math.min(viewport().width - 16, editor ? 900 : tab === "skin_daily" ? 396 : 490)}
      onCancel={closeSkins}
      scrollable={true}
    >
      <h2>{title}</h2>
      {editor ? (
        <div className="skin-tabs">
          {tabs.map((key) => (
            <button
              key={key}
              className={tab === key ? "mui-tonal" : "mui-text"}
              aria-pressed={tab === key}
              id={key}
              onClick={() => {
                if (!have && key !== tab) draft.value = equippedLook();
                page.value = key;
                editing.value = 0;
                notice.value = "";
              }}
            >
              {t(l, key)}
            </button>
          ))}
        </div>
      ) : undefined}
      <DialogBody>
        {tab === "skin_daily" ? (
          reward(l, w, props.reduced)
        ) : tab === "skin_stars" ? (
          walletView(l, w)
        ) : (
          <div className={viewport().width >= 760 ? "skin-wide" : "skin-stack"}>
            {preview(l, props.dark, props.reduced)}
            <div className="skin-editor">
              {tab === "skin_looks" ? looks(l, w, props.dark) : tab === "skin_background" ? backgrounds(l) : timing(l)}
            </div>
          </div>
        )}
      </DialogBody>
      {error ? (
        <div className="skin-row">
          <p>{t(l, error)}</p>
          {error === "practice_unlock_error" ? (
            <button id="skin-retry" onClick={refreshSkinDew}>
              {t(l, "skin_retry")}
            </button>
          ) : undefined}
        </div>
      ) : undefined}
      {tab === "skin_stars" || (editor && !have && !skinDewBusy.value) ? (
        <DialogActions>
          {tab === "skin_stars" ? (
            <button id="skin-wallet-back" className="mui-tonal" onClick={() => { page.value = "skin_looks"; }}>
              {t(l, "back_button")}
            </button>
          ) : (
            <button
              id="skin-apply"
              className="mui-filled"
              onClick={() => { confirm.value = id; }}
            >
              {t(l, "skin_unlock") + " · " + (id === ember ? String(emberDew) + " Dew" : "★ " + starCost[id])}
            </button>
          )}
        </DialogActions>
      ) : undefined}
    </Dialog>
  );
}
