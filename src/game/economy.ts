import { ITEMS } from './data';
import { SettlementMarket } from './types';

/**
 * Computes dynamic item price driven by base value, scarcity factor,
 * settlement stock levels, local demand multiplier, and player reputation/barter skill.
 */
export function calculateItemPrice(
  itemId: string,
  market: SettlementMarket,
  mode: 'buy' | 'sell',
  factionRep: number,
  barterSkill: number
): number {
  const item = ITEMS[itemId];
  if (!item) return 1;

  const stock = market.stock[itemId] ?? 0;
  const demand = market.demand[itemId] ?? 1.0;
  const scarcity = item.scarcityFactor ?? 1.0;

  // Low stock pushes prices upward; surplus pushes prices downward
  const stockFactor = Math.max(0.65, Math.min(1.65, 1.35 - stock * 0.032));
  const repMod = Math.max(0.75, Math.min(1.35, 1 - factionRep * 0.002));
  const barterMod = Math.max(0.8, 1 - barterSkill * 0.015);

  const raw = item.baseValue * scarcity * demand * stockFactor;
  if (mode === 'buy') {
    return Math.max(1, Math.round(raw * 1.18 * repMod * barterMod));
  }
  const sellBonus = 1 + barterSkill * 0.018;
  return Math.max(1, Math.round(raw * 0.68 * (2 - repMod) * sellBonus));
}

/**
 * Gently ticks market supply & demand over game hours so economy reacts to scarcity.
 */
export function tickMarketEconomy(market: SettlementMarket, dtHours: number): SettlementMarket {
  const nextStock = { ...market.stock };
  const nextDemand = { ...market.demand };

  for (const itemId of Object.keys(nextStock)) {
    const qty = nextStock[itemId];
    const target = itemId === 'ammo_rifle' ? 60 : 8;
    const drift = (target - qty) * 0.02 * dtHours;
    nextStock[itemId] = Math.max(0, Math.round((qty + drift) * 100) / 100);
  }

  for (const itemId of Object.keys(nextDemand)) {
    const qty = nextStock[itemId] ?? 0;
    const pressure = qty < 4 ? 0.06 : qty > 16 ? -0.05 : 0;
    nextDemand[itemId] = Math.max(
      0.55,
      Math.min(2.0, nextDemand[itemId] + pressure * dtHours)
    );
  }

  return {
    ...market,
    stock: nextStock,
    demand: nextDemand,
  };
}

/**
 * Executes a buy or sell transaction against a settlement market.
 */
export function evaluateTrade(
  market: SettlementMarket,
  itemId: string,
  qty: number,
  mode: 'buy' | 'sell',
  playerCoins: number,
  factionRep: number,
  barterSkill: number
): { ok: boolean; unitPrice: number; totalCost: number; reason?: string } {
  if (qty <= 0) return { ok: false, unitPrice: 0, totalCost: 0, reason: 'Invalid quantity' };
  const unitPrice = calculateItemPrice(itemId, market, mode, factionRep, barterSkill);
  const totalCost = unitPrice * qty;

  if (mode === 'buy') {
    if ((market.stock[itemId] ?? 0) < qty) {
      return { ok: false, unitPrice, totalCost, reason: 'Out of stock' };
    }
    if (playerCoins < totalCost) {
      return { ok: false, unitPrice, totalCost, reason: 'Not enough coins' };
    }
    return { ok: true, unitPrice, totalCost };
  }

  if (market.coins < totalCost) {
    return { ok: false, unitPrice, totalCost, reason: 'Trader lacks coins' };
  }
  return { ok: true, unitPrice, totalCost };
}
