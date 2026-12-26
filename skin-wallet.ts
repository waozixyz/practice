// Prices in stars. Ember is a separate account entitlement and has no star price.
export const names = ["Lotus", "Tidal", "Ember", "Orbit", "Bloom", "Classic"];
export const starCost = [0, 60, 0, 100, 120, 0];
export const ember = 2;
export const classic = 5;
export const rewards = [10, 10, 15, 15, 20, 20, 30];
export const packStars = [40, 110, 240];
export const emberDew = 40;
export const packDew = [20, 50, 100];

export interface Wallet {
  claims: number;
  lastDay: number;
  unlocked: number[];
  activity: number[];
}

export function newWallet(): Wallet {
  return { claims: 0, lastDay: 0, unlocked: [], activity: [] };
}

export function earned(wallet: Wallet): number {
  let stars = Math.floor(wallet.claims / 7) * 120;
  for (let i = 0; i < wallet.claims % 7; i++) stars += rewards[i];
  return stars;
}

export function localBalance(wallet: Wallet): number {
  let amount = earned(wallet);
  for (const id of wallet.unlocked) amount -= starCost[id];
  return amount;
}

export function claim(wallet: Wallet, day: number): Wallet {
  if (day <= wallet.lastDay) return wallet;
  return {
    claims: wallet.claims + 1,
    lastDay: day,
    unlocked: wallet.unlocked,
    activity: [rewards[wallet.claims % 7], ...wallet.activity.slice(0, 4)]
  };
}

export function unlock(wallet: Wallet, id: number, available: number): Wallet {
  if (!(starCost[id] > 0) || wallet.unlocked.includes(id) || available < starCost[id]) {
    return wallet;
  }
  return {
    ...wallet,
    unlocked: [...wallet.unlocked, id],
    activity: [-id, ...wallet.activity.slice(0, 4)]
  };
}

// A backup can restore earned rewards but never grant Dew, Ember or a pack.
export function mergeWallet(a: Wallet, b: Wallet): Wallet {
  const latest = b.claims > a.claims ? b : a;
  const unlocked = a.unlocked.slice();
  for (const id of b.unlocked) {
    if (!unlocked.includes(id)) unlocked.push(id);
  }
  return { ...latest, unlocked, lastDay: Math.max(a.lastDay, b.lastDay) };
}
