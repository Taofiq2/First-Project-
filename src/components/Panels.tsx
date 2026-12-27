import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import {
  ActivePanel,
  GameSettings,
  GraphicsPreset,
  HudSnapshot,
  StructureType,
} from '../game/types';
import {
  CRAFTING_RECIPES,
  DIALOGUE_TREES,
  ITEMS,
  STRUCTURE_BLUEPRINTS,
} from '../game/data';
import { canCraftRecipe, countItem } from '../game/survival';
import { calculateItemPrice } from '../game/economy';
import { listSaveSlotMetas, SAVE_SLOTS, deleteSaveSlot } from '../game/storage';
import { getRiverCenterZ } from '../game/noise';
import { GdScriptViewer } from './GdScriptViewer';

interface PanelsProps {
  snap: HudSnapshot;
  onClose: () => void;
  onSwitchPanel: (p: ActivePanel) => void;
  onUseItem: (itemId: string) => void;
  onTransferStorage: (itemId: string, dir: 'to_storage' | 'to_inv') => void;
  onCraft: (recipeId: string) => void;
  onSelectBuild: (type: StructureType) => void;
  onDialogueChoice: (index: number) => void;
  onTrade: (itemId: string, qty: number, mode: 'buy' | 'sell') => void;
  onSaveSlot: (slotId: string) => void;
  onLoadSlot: (slotId: string) => void;
  onUpdateSettings: (partial: Partial<GameSettings>) => void;
}

const FullMapCanvas: React.FC<{ snap: HudSnapshot }> = ({ snap }) => {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    const radius = snap.world.worldRadius;
    const toX = (wx: number) => ((wx + radius) / (radius * 2)) * w;
    const toY = (wz: number) => ((wz + radius) / (radius * 2)) * h;

    ctx.fillStyle = '#19221d';
    ctx.fillRect(0, 0, w, h);

    // Mountain northern range band
    ctx.fillStyle = '#2d3338';
    ctx.fillRect(0, 0, w, toY(-62));

    // City & Industrial zones
    ctx.fillStyle = '#33312d';
    ctx.fillRect(toX(28), toY(-42), toX(80) - toX(28), toY(8) - toY(-42));
    ctx.fillStyle = '#382c23';
    ctx.fillRect(toX(26), toY(20), toX(78) - toX(26), toY(72) - toY(20));

    // Faction territories
    for (const f of snap.factions) {
      ctx.strokeStyle = f.color + '88';
      ctx.fillStyle = f.color + '1c';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(toX(f.territoryCenter.x), toY(f.territoryCenter.z), (f.territoryRadius / (radius * 2)) * w, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // River curve
    ctx.strokeStyle = '#3d778c';
    ctx.lineWidth = 10;
    ctx.beginPath();
    for (let wx = -radius; wx <= radius; wx += 6) {
      const sy = toY(getRiverCenterZ(wx));
      if (wx === -radius) ctx.moveTo(toX(wx), sy);
      else ctx.lineTo(toX(wx), sy);
    }
    ctx.stroke();

    // Landmarks & Labels
    ctx.font = '11px Manrope, sans-serif';
    ctx.textAlign = 'center';
    for (const lm of snap.world.landmarks) {
      const lx = toX(lm.x);
      const ly = toY(lm.z);
      ctx.fillStyle = lm.id === 'eclipse_tower' ? '#f0a449' : '#ece6da';
      ctx.beginPath();
      ctx.arc(lx, ly, lm.id === 'eclipse_tower' ? 5 : 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ece6da';
      ctx.fillText(lm.name, lx, ly - 8);
    }

    // Built structures
    ctx.fillStyle = '#7dbb7a';
    for (const st of snap.world.structures) {
      ctx.fillRect(toX(st.x) - 3, toY(st.z) - 3, 6, 6);
    }

    // Player marker
    ctx.fillStyle = '#f0a449';
    ctx.beginPath();
    ctx.arc(toX(snap.player.x), toY(snap.player.z), 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0d1113';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }, [snap]);

  return <canvas ref={ref} width={560} height={380} className="w-full h-auto border border-[#ece6da]/15" />;
};

export const Panels: React.FC<PanelsProps> = ({
  snap,
  onClose,
  onSwitchPanel,
  onUseItem,
  onTransferStorage,
  onCraft,
  onSelectBuild,
  onDialogueChoice,
  onTrade,
  onSaveSlot,
  onLoadSlot,
  onUpdateSettings,
}) => {
  const [invTab, setInvTab] = useState<'pack' | 'craft' | 'storage'>('pack');
  const [, setTick] = useState(0);

  if (snap.activePanel === 'none') return null;

  const panelTabs: Array<{ id: ActivePanel; label: string }> = [
    { id: 'inventory', label: 'Inventory' },
    { id: 'map', label: 'Map' },
    { id: 'quests', label: 'Journal' },
    { id: 'build', label: 'Build' },
    { id: 'stats', label: 'Character' },
    { id: 'saves', label: 'Saves' },
    { id: 'settings', label: 'Settings' },
    { id: 'gdscript', label: 'GDScript' },
  ];

  const isMenuPanel = panelTabs.some((t) => t.id === snap.activePanel);

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#090c0e]/74 p-3 md:p-6">
      <div className="eclipse-panel w-full max-w-3xl max-h-[86vh] flex flex-col overflow-hidden">
        {/* Header Bar */}
        <div className="flex items-center justify-between border-b border-[#ece6da]/14 px-4 py-3 gap-2">
          {isMenuPanel ? (
            <div className="flex items-center gap-1 overflow-x-auto">
              {panelTabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onSwitchPanel(tab.id)}
                  className={`px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer ${
                    snap.activePanel === tab.id
                      ? 'bg-[#d9822b] text-[#0d1113]'
                      : 'text-[#bfb7a7] hover:text-[#ece6da] hover:bg-[#1f282d]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          ) : (
            <h2 className="font-display text-2xl font-bold uppercase tracking-wider text-[#ece6da]">
              {snap.activePanel === 'dialogue' ? snap.activeDialogue?.npcName : 'Trade Ledger'}
            </h2>
          )}
          <button
            type="button"
            aria-label="Close panel"
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center text-[#bfb7a7] hover:text-[#ece6da] hover:bg-[#1f282d] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 overflow-y-auto flex-1 text-sm">
          {/* INVENTORY & CRAFTING */}
          {snap.activePanel === 'inventory' && (
            <div>
              <div className="flex items-center justify-between mb-4 gap-3 flex-wrap">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setInvTab('pack')}
                    className={`px-3 py-1 text-xs cursor-pointer ${invTab === 'pack' ? 'bg-[#2a3439] text-[#f0a449]' : 'text-[#bfb7a7]'}`}
                  >
                    Backpack ({snap.player.inventory.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setInvTab('craft')}
                    className={`px-3 py-1 text-xs cursor-pointer ${invTab === 'craft' ? 'bg-[#2a3439] text-[#f0a449]' : 'text-[#bfb7a7]'}`}
                  >
                    Crafting
                  </button>
                  <button
                    type="button"
                    onClick={() => setInvTab('storage')}
                    className={`px-3 py-1 text-xs cursor-pointer ${invTab === 'storage' ? 'bg-[#2a3439] text-[#f0a449]' : 'text-[#bfb7a7]'}`}
                  >
                    Stash ({snap.player.storage.length})
                  </button>
                </div>
                <div className="text-xs text-[#bfb7a7] font-mono-num">
                  Coins {snap.player.stats.scrapCoins} ·{' '}
                  {snap.player.nearWorkbench ? 'Workbench Active' : 'Field Crafting'}
                </div>
              </div>

              {invTab === 'pack' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {snap.player.inventory.map((slot, idx) => {
                    const def = ITEMS[slot.itemId];
                    if (!def) return null;
                    const isArmorEquipped = snap.player.armorItemId === slot.itemId;
                    return (
                      <div
                        key={`${slot.itemId}_${idx}`}
                        className="flex items-center justify-between gap-3 bg-[#151c20] border border-[#ece6da]/10 p-2.5"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="w-4 h-4 shrink-0 block" style={{ backgroundColor: def.color }} />
                          <div className="min-w-0">
                            <div className="text-[#ece6da] text-xs font-medium truncate">
                              {def.name} <span className="text-[#857e72] font-mono-num">x{slot.qty}</span>
                            </div>
                            <div className="text-[11px] text-[#857e72] truncate">
                              {slot.durability !== undefined
                                ? `Durability ${slot.durability}/${def.maxDurability}`
                                : def.description}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {(def.category === 'consumable' || def.category === 'armor') && (
                            <button
                              type="button"
                              onClick={() => onUseItem(slot.itemId)}
                              className="px-2.5 py-1 bg-[#253036] hover:bg-[#d9822b] hover:text-[#0d1113] text-[11px] text-[#ece6da] cursor-pointer"
                            >
                              {isArmorEquipped ? 'Equipped' : def.category === 'armor' ? 'Equip' : 'Use'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onTransferStorage(slot.itemId, 'to_storage')}
                            className="px-2 py-1 bg-[#1b2327] text-[10px] text-[#bfb7a7] hover:text-[#ece6da] cursor-pointer"
                          >
                            Stash
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {invTab === 'craft' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {CRAFTING_RECIPES.map((r) => {
                    const check = canCraftRecipe(r.id, snap.player.inventory, snap.player.nearWorkbench);
                    return (
                      <div key={r.id} className="bg-[#151c20] border border-[#ece6da]/10 p-3 flex flex-col justify-between gap-2">
                        <div>
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="text-xs font-semibold text-[#ece6da]">{r.name}</span>
                            {r.requiresWorkbench && (
                              <span className="text-[10px] text-[#f0a449]">Workbench</span>
                            )}
                          </div>
                          <p className="text-[11px] text-[#857e72] mt-0.5">{r.description}</p>
                          <div className="text-[11px] text-[#bfb7a7] mt-1.5 font-mono-num">
                            {r.inputs
                              .map((inp) => `${ITEMS[inp.itemId]?.name ?? inp.itemId} ${countItem(snap.player.inventory, inp.itemId)}/${inp.qty}`)
                              .join(' · ')}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={!check.ok}
                          onClick={() => onCraft(r.id)}
                          className={`py-1.5 text-xs font-medium cursor-pointer ${
                            check.ok
                              ? 'bg-[#d9822b] text-[#0d1113] hover:bg-[#e5923d]'
                              : 'bg-[#20272b] text-[#6d7478] cursor-not-allowed'
                          }`}
                        >
                          {check.ok ? 'Craft' : check.reason}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              {invTab === 'storage' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {snap.player.storage.length === 0 ? (
                    <div className="text-[#857e72] text-xs py-6">Storage locker is empty.</div>
                  ) : (
                    snap.player.storage.map((slot, idx) => {
                      const def = ITEMS[slot.itemId];
                      if (!def) return null;
                      return (
                        <div
                          key={`${slot.itemId}_${idx}`}
                          className="flex items-center justify-between bg-[#151c20] border border-[#ece6da]/10 p-2.5"
                        >
                          <span className="text-xs text-[#ece6da]">
                            {def.name} <span className="text-[#857e72] font-mono-num">x{slot.qty}</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => onTransferStorage(slot.itemId, 'to_inv')}
                            className="px-2.5 py-1 bg-[#253036] hover:bg-[#d9822b] hover:text-[#0d1113] text-[11px] cursor-pointer"
                          >
                            Take
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          )}

          {/* WORLD MAP */}
          {snap.activePanel === 'map' && (
            <div className="space-y-3">
              <FullMapCanvas snap={snap} />
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs text-[#bfb7a7]">
                {snap.world.landmarks.map((lm) => (
                  <div key={lm.id} className="bg-[#151c20] px-2.5 py-1.5">
                    <div className="text-[#ece6da] font-medium">{lm.name}</div>
                    <div className="text-[10px] text-[#857e72] capitalize">{lm.biome}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* QUEST JOURNAL & FACTIONS */}
          {snap.activePanel === 'quests' && (
            <div className="space-y-5">
              <div>
                <h3 className="text-xs uppercase tracking-wider text-[#bfb7a7] mb-2">Missions</h3>
                <div className="space-y-2.5">
                  {snap.quests.map((q) => (
                    <div key={q.id} className="bg-[#151c20] border border-[#ece6da]/10 p-3">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-sm font-semibold text-[#ece6da]">{q.title}</span>
                        <span className="text-[11px] capitalize text-[#f0a449]">{q.status}</span>
                      </div>
                      <p className="text-xs text-[#857e72] mt-0.5 mb-2">{q.summary}</p>
                      <div className="space-y-1 text-xs">
                        {q.objectives.map((o) => (
                          <div
                            key={o.id}
                            className={`flex justify-between ${o.done ? 'text-[#7dbb7a] line-through' : 'text-[#ece6da]'}`}
                          >
                            <span>{o.text}</span>
                            <span className="font-mono-num">
                              {o.progress}/{o.required}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h3 className="text-xs uppercase tracking-wider text-[#bfb7a7] mb-2">Factions</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {snap.factions.map((f) => (
                    <div key={f.id} className="bg-[#151c20] border border-[#ece6da]/10 p-2.5">
                      <div className="flex justify-between text-xs mb-0.5">
                        <span className="font-semibold text-[#ece6da]">{f.name}</span>
                        <span className={`font-mono-num ${f.hostile ? 'text-[#e06a58]' : 'text-[#7dbb7a]'}`}>
                          Rep {f.reputation}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#857e72]">{f.description}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* BUILD MENU */}
          {snap.activePanel === 'build' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {Object.values(STRUCTURE_BLUEPRINTS).map((bp) => {
                const canAfford = bp.costs.every((c) => countItem(snap.player.inventory, c.itemId) >= c.qty);
                return (
                  <div key={bp.id} className="bg-[#151c20] border border-[#ece6da]/10 p-3 flex flex-col justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-[#ece6da]">{bp.name}</div>
                      <p className="text-xs text-[#857e72] mt-0.5">{bp.description}</p>
                      <div className="text-[11px] font-mono-num text-[#bfb7a7] mt-1.5">
                        {bp.costs.map((c) => `${ITEMS[c.itemId]?.name ?? c.itemId} ${c.qty}`).join(' · ')}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={!canAfford}
                      onClick={() => onSelectBuild(bp.id)}
                      className={`py-1.5 text-xs font-medium cursor-pointer ${
                        canAfford
                          ? 'bg-[#d9822b] text-[#0d1113] hover:bg-[#e5923d]'
                          : 'bg-[#20272b] text-[#6d7478] cursor-not-allowed'
                      }`}
                    >
                      {canAfford ? 'Place Structure' : 'Insufficient Materials'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* CHARACTER STATS */}
          {snap.activePanel === 'stats' && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono-num">
              {[
                { label: 'Level', value: snap.player.stats.level },
                { label: 'XP', value: `${snap.player.stats.xp}/${snap.player.stats.nextLevelXp}` },
                { label: 'Scrap Coins', value: snap.player.stats.scrapCoins },
                { label: 'Days Survived', value: snap.world.dayCount },
                { label: 'Hostiles Defeated', value: snap.player.stats.kills },
                { label: 'Gathered', value: snap.player.stats.gathered },
                { label: 'Crafted', value: snap.player.stats.crafted },
                { label: 'Structures Built', value: snap.player.stats.built },
                { label: 'Combat Skill', value: snap.player.stats.combatSkill },
                { label: 'Survival Skill', value: snap.player.stats.survivalSkill },
                { label: 'Stealth Skill', value: snap.player.stats.stealthSkill },
                { label: 'Distance (m)', value: Math.round(snap.player.stats.distanceTraveled) },
              ].map((s) => (
                <div key={s.label} className="bg-[#151c20] border border-[#ece6da]/10 p-3">
                  <div className="text-[10px] uppercase text-[#857e72] font-sans">{s.label}</div>
                  <div className="text-lg text-[#ece6da] mt-0.5">{s.value}</div>
                </div>
              ))}
            </div>
          )}

          {/* DIALOGUE */}
          {snap.activePanel === 'dialogue' && snap.activeDialogue && (() => {
            const tree = DIALOGUE_TREES[snap.activeDialogue.treeId];
            const node = tree?.nodes[snap.activeDialogue.nodeId];
            if (!node) return null;
            return (
              <div className="space-y-4">
                <p className="text-sm text-[#ece6da] leading-relaxed">{node.text}</p>
                <div className="flex flex-col gap-2">
                  {node.choices.map((ch, idx) => {
                    if (ch.condition?.hasItem) {
                      if (countItem(snap.player.inventory, ch.condition.hasItem.itemId) < ch.condition.hasItem.qty) {
                        return null;
                      }
                    }
                    if (ch.condition?.questId && ch.condition.questStatus) {
                      const q = snap.quests.find((x) => x.id === ch.condition?.questId);
                      if (q && q.status !== ch.condition.questStatus) return null;
                    }
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => onDialogueChoice(idx)}
                        className="text-left px-4 py-2.5 bg-[#1b2429] hover:bg-[#d9822b] hover:text-[#0d1113] border border-[#ece6da]/14 text-xs font-medium cursor-pointer transition-colors"
                      >
                        {ch.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })()}

          {/* ECONOMY / TRADER */}
          {snap.activePanel === 'trade' && snap.activeMarketId && (() => {
            const market = snap.markets.find((m) => m.id === snap.activeMarketId);
            if (!market) return null;
            const faction = snap.factions.find((f) => f.id === market.faction);
            const rep = faction?.reputation ?? 0;
            return (
              <div className="space-y-4">
                <div className="flex justify-between text-xs text-[#bfb7a7] font-mono-num">
                  <span>{market.name} · Trader Coins {market.coins}</span>
                  <span>Your Coins {snap.player.stats.scrapCoins} · Rep {rep}</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <h3 className="text-xs uppercase tracking-wider text-[#bfb7a7] mb-2">Buy</h3>
                    <div className="space-y-1.5">
                      {Object.entries(market.stock).map(([itemId, qty]) => {
                        const def = ITEMS[itemId];
                        if (!def || qty <= 0) return null;
                        const price = calculateItemPrice(itemId, market, 'buy', rep, snap.player.stats.barterSkill);
                        return (
                          <div key={itemId} className="flex items-center justify-between bg-[#151c20] p-2 text-xs">
                            <span>
                              {def.name} <span className="text-[#857e72] font-mono-num">({Math.floor(qty)})</span>
                            </span>
                            <button
                              type="button"
                              onClick={() => onTrade(itemId, 1, 'buy')}
                              className="px-2.5 py-1 bg-[#253036] hover:bg-[#d9822b] hover:text-[#0d1113] font-mono-num cursor-pointer"
                            >
                              {price}c
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                  <div>
                    <h3 className="text-xs uppercase tracking-wider text-[#bfb7a7] mb-2">Sell</h3>
                    <div className="space-y-1.5">
                      {snap.player.inventory.map((slot, idx) => {
                        const def = ITEMS[slot.itemId];
                        if (!def || def.category === 'quest') return null;
                        const price = calculateItemPrice(slot.itemId, market, 'sell', rep, snap.player.stats.barterSkill);
                        return (
                          <div key={`${slot.itemId}_${idx}`} className="flex items-center justify-between bg-[#151c20] p-2 text-xs">
                            <span>
                              {def.name} <span className="text-[#857e72] font-mono-num">x{slot.qty}</span>
                            </span>
                            <button
                              type="button"
                              onClick={() => onTrade(slot.itemId, 1, 'sell')}
                              className="px-2.5 py-1 bg-[#253036] hover:bg-[#5d8a5a] text-[#ece6da] font-mono-num cursor-pointer"
                            >
                              +{price}c
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* SAVE / LOAD SLOTS */}
          {snap.activePanel === 'saves' && (() => {
            const metas = listSaveSlotMetas();
            return (
              <div className="space-y-2.5">
                {SAVE_SLOTS.map((slotId, i) => {
                  const meta = metas[i];
                  return (
                    <div key={slotId} className="flex items-center justify-between gap-3 bg-[#151c20] border border-[#ece6da]/12 p-3">
                      <div>
                        <div className="text-xs font-semibold text-[#ece6da] uppercase">
                          {slotId === 'autosave' ? 'Autosave' : `Slot ${i + 1}`}
                        </div>
                        <div className="text-[11px] text-[#857e72] font-mono-num">
                          {meta
                            ? `Day ${meta.day} · Lvl ${meta.level} · HP ${meta.health}`
                            : 'Empty'}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {slotId !== 'autosave' && (
                          <button
                            type="button"
                            onClick={() => {
                              onSaveSlot(slotId);
                              setTick((t) => t + 1);
                            }}
                            className="px-3 py-1 bg-[#d9822b] text-[#0d1113] text-xs font-medium cursor-pointer"
                          >
                            Save
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={!meta}
                          onClick={() => onLoadSlot(slotId)}
                          className={`px-3 py-1 text-xs cursor-pointer ${
                            meta ? 'bg-[#253036] text-[#ece6da] hover:bg-[#33424a]' : 'bg-[#1c2226] text-[#5c6368] cursor-not-allowed'
                          }`}
                        >
                          Load
                        </button>
                        {meta && (
                          <button
                            type="button"
                            onClick={() => {
                              deleteSaveSlot(slotId);
                              setTick((t) => t + 1);
                            }}
                            className="px-2 py-1 text-[11px] text-[#c44a3a] hover:bg-[#2a1d1c] cursor-pointer"
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })()}

          {/* SETTINGS */}
          {snap.activePanel === 'settings' && (
            <div className="space-y-4 max-w-md">
              <div>
                <label className="block text-xs text-[#bfb7a7] mb-1.5">Graphics Preset</label>
                <div className="grid grid-cols-4 gap-1.5">
                  {(['low', 'medium', 'high', 'ultra'] as GraphicsPreset[]).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => onUpdateSettings({ graphicsPreset: p })}
                      className={`py-2 text-xs uppercase tracking-wider cursor-pointer ${
                        snap.settings.graphicsPreset === p
                          ? 'bg-[#d9822b] text-[#0d1113] font-semibold'
                          : 'bg-[#1b2328] text-[#bfb7a7]'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs text-[#bfb7a7] mb-1">
                  Render Distance ({snap.settings.renderDistance === 1 ? 'Near' : snap.settings.renderDistance === 2 ? 'Balanced' : 'Far'})
                </label>
                <input
                  type="range"
                  min={1}
                  max={3}
                  step={1}
                  value={snap.settings.renderDistance}
                  onChange={(e) => onUpdateSettings({ renderDistance: Number(e.target.value) })}
                  className="w-full accent-[#d9822b]"
                />
              </div>

              <div>
                <label className="block text-xs text-[#bfb7a7] mb-1">
                  Master Volume ({Math.round(snap.settings.volume * 100)}%)
                </label>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={snap.settings.volume}
                  onChange={(e) => onUpdateSettings({ volume: Number(e.target.value) })}
                  className="w-full accent-[#d9822b]"
                />
              </div>

              <div className="flex items-center justify-between text-xs">
                <span className="text-[#bfb7a7]">Touch Controls</span>
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ showTouchControls: !snap.settings.showTouchControls })}
                  className="px-3 py-1 bg-[#1b2328] text-[#ece6da] border border-[#ece6da]/16 cursor-pointer"
                >
                  {snap.settings.showTouchControls ? 'On' : 'Off'}
                </button>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#bfb7a7]">Mute Audio</span>
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ muted: !snap.settings.muted })}
                  className="px-3 py-1 bg-[#1b2328] text-[#ece6da] border border-[#ece6da]/16 cursor-pointer"
                >
                  {snap.settings.muted ? 'Muted' : 'Active'}
                </button>
              </div>
            </div>
          )}

          {/* GODOT GDSCRIPT SOURCE */}
          {snap.activePanel === 'gdscript' && <GdScriptViewer />}
        </div>
      </div>
    </div>
  );
};
