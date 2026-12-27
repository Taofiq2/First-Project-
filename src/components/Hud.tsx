import React, { useEffect, useRef } from 'react';
import {
  Backpack,
  Compass,
  Hammer,
  Map as MapIcon,
  Pause,
  ScrollText,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { ActivePanel, HudSnapshot } from '../game/types';
import { ITEMS, STRUCTURE_BLUEPRINTS, WEATHER_PROFILES } from '../game/data';
import { getRiverCenterZ } from '../game/noise';

interface HudProps {
  snap: HudSnapshot;
  onSelectSlot: (idx: number) => void;
  onOpenPanel: (panel: ActivePanel) => void;
  onTogglePause: () => void;
  onToggleMute: () => void;
  onAction: (action: 'attack' | 'interact' | 'jump' | 'crouch' | 'reload' | 'sprint') => void;
  onTouchMove: (x: number, y: number) => void;
  onCancelBuild: () => void;
  onConfirmBuild: () => void;
}

const MinimapCanvas: React.FC<{ snap: HudSnapshot }> = ({ snap }) => {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = canvas.width;
    const half = size / 2;
    const scale = 1.45; // px per meter around player

    ctx.fillStyle = '#12181b';
    ctx.fillRect(0, 0, size, size);

    // Subtle river band projected relative to player
    ctx.strokeStyle = 'rgba(72, 134, 156, 0.72)';
    ctx.lineWidth = 10;
    ctx.beginPath();
    for (let sx = -half - 10; sx <= half + 10; sx += 8) {
      const wx = snap.player.x + sx / scale;
      const wz = getRiverCenterZ(wx);
      const sy = half + (wz - snap.player.z) * scale;
      if (sx === -half - 10) ctx.moveTo(half + sx, sy);
      else ctx.lineTo(half + sx, sy);
    }
    ctx.stroke();

    // Landmarks
    for (const lm of snap.world.landmarks) {
      const dx = (lm.x - snap.player.x) * scale;
      const dy = (lm.z - snap.player.z) * scale;
      if (Math.abs(dx) > half + 8 || Math.abs(dy) > half + 8) continue;
      ctx.fillStyle = lm.id === 'eclipse_tower' ? '#f0a449' : '#bfb7a7';
      ctx.beginPath();
      ctx.arc(half + dx, half + dy, lm.id === 'eclipse_tower' ? 4 : 2.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // Active quest marker
    if (snap.activeQuestTarget) {
      const qx = Math.max(-half + 7, Math.min(half - 7, (snap.activeQuestTarget.x - snap.player.x) * scale));
      const qy = Math.max(-half + 7, Math.min(half - 7, (snap.activeQuestTarget.z - snap.player.z) * scale));
      ctx.strokeStyle = '#f0a449';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(half + qx, half + qy, 5, 0, Math.PI * 2);
      ctx.stroke();
    }

    // NPCs
    for (const n of snap.npcs) {
      if (!n.alive) continue;
      const dx = (n.x - snap.player.x) * scale;
      const dy = (n.z - snap.player.z) * scale;
      if (Math.hypot(dx, dy) > half - 4) continue;
      ctx.fillStyle = n.role === 'enemy' ? '#d94c3a' : '#73b36f';
      ctx.fillRect(half + dx - 2, half + dy - 2, 4, 4);
    }

    // Player chevron
    ctx.save();
    ctx.translate(half, half);
    ctx.rotate(snap.player.yaw);
    ctx.fillStyle = '#ece6da';
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(4.5, 5);
    ctx.lineTo(-4.5, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }, [snap]);

  return (
    <canvas
      ref={ref}
      width={116}
      height={116}
      className="w-[108px] h-[108px] block border border-[#ece6da]/20 bg-[#12181b]"
    />
  );
};

const SHORT_LABEL: Record<string, string> = {
  wrench: 'Wrench',
  spear: 'Spear',
  rifle: 'Carbine',
  pulse_rifle: 'Marksman',
  bandage: 'Bandage',
  medkit: 'Medkit',
  water_flask: 'Water',
  stew: 'Stew',
  berries: 'Berries',
  raw_ration: 'Meat',
  scav_coat: 'Coat',
  raider_plate: 'Armor',
};

function formatClock(hours: number): string {
  const h = Math.floor(hours) % 24;
  const m = Math.floor((hours % 1) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export const Hud: React.FC<HudProps> = ({
  snap,
  onSelectSlot,
  onOpenPanel,
  onTogglePause,
  onToggleMute,
  onAction,
  onTouchMove,
  onCancelBuild,
  onConfirmBuild,
}) => {
  const v = snap.player.vitals;
  const wp = WEATHER_PROFILES[snap.world.weather];
  const equipped = snap.player.hotbar[snap.player.equippedSlot];
  const equippedDef = equipped ? ITEMS[equipped.itemId] : null;
  const ammoTotal = equippedDef?.ammoType
    ? snap.player.inventory.filter((i) => i.itemId === equippedDef.ammoType).reduce((a, b) => a + b.qty, 0)
    : 0;

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-3 md:p-4">
      {/* Low-HP / Damage peripheral vignette */}
      {(v.health < 35 || snap.combat.damageFlash > 0.05) && (
        <div
          className="fixed inset-0 pointer-events-none"
          style={{
            boxShadow: `inset 0 0 120px rgba(196, 56, 42, ${Math.min(0.65, snap.combat.damageFlash * 0.55 + (v.health < 35 ? (35 - v.health) / 70 : 0))})`,
          }}
        />
      )}

      {/* Center Reticle */}
      {snap.activePanel === 'none' && !snap.buildMode.active && (
        <div
          className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none"
          aria-hidden="true"
        >
          <svg width="24" height="24" viewBox="0 0 24 24">
            <line x1="12" y1="3" x2="12" y2="8" stroke="rgba(236,230,218,0.75)" strokeWidth="1.5" />
            <line x1="12" y1="16" x2="12" y2="21" stroke="rgba(236,230,218,0.75)" strokeWidth="1.5" />
            <line x1="3" y1="12" x2="8" y2="12" stroke="rgba(236,230,218,0.75)" strokeWidth="1.5" />
            <line x1="16" y1="12" x2="21" y2="12" stroke="rgba(236,230,218,0.75)" strokeWidth="1.5" />
            {snap.combat.hitMarkerTimer > 0 && (
              <>
                <line x1="6" y1="6" x2="10" y2="10" stroke="#f0a449" strokeWidth="2" />
                <line x1="18" y1="6" x2="14" y2="10" stroke="#f0a449" strokeWidth="2" />
                <line x1="6" y1="18" x2="10" y2="14" stroke="#f0a449" strokeWidth="2" />
                <line x1="18" y1="18" x2="14" y2="14" stroke="#f0a449" strokeWidth="2" />
              </>
            )}
          </svg>
        </div>
      )}

      {/* Top Row: Perimeter Clusters */}
      <div className="flex items-start justify-between gap-4">
        {/* Top-Left: Vitals & Survival Conditions */}
        <div className="bg-[#0e1316]/82 border border-[#ece6da]/14 px-3 py-2.5 w-52 sm:w-56">
          <div className="flex items-baseline justify-between mb-1">
            <span className="text-[10px] uppercase tracking-widest text-[#bfb7a7]">HP</span>
            <span className="font-mono-num text-sm font-semibold text-[#ece6da]">
              {Math.round(v.health)}/{Math.round(v.maxHealth)}
            </span>
          </div>
          <div className="h-2 bg-[#232b30] mb-2 overflow-hidden">
            <div
              className="h-full bg-[#c44a3a] transition-all duration-150"
              style={{ width: `${Math.max(0, Math.min(100, (v.health / v.maxHealth) * 100))}%` }}
            />
          </div>

          <div className="flex items-baseline justify-between mb-0.5">
            <span className="text-[10px] uppercase tracking-widest text-[#bfb7a7]">Stamina</span>
            <span className="font-mono-num text-[11px] text-[#d9c8a5]">{Math.round(v.stamina)}</span>
          </div>
          <div className="h-1.5 bg-[#232b30] mb-2 overflow-hidden">
            <div
              className="h-full bg-[#d9a44b] transition-all duration-100"
              style={{ width: `${Math.max(0, Math.min(100, (v.stamina / v.maxStamina) * 100))}%` }}
            />
          </div>

          <div className="grid grid-cols-3 gap-2 text-[11px] font-mono-num">
            <div>
              <div className="text-[9px] uppercase text-[#857e72]">Food</div>
              <div className={v.hunger < 25 ? 'text-[#e06a58]' : 'text-[#ece6da]'}>{Math.round(v.hunger)}%</div>
            </div>
            <div>
              <div className="text-[9px] uppercase text-[#857e72]">Water</div>
              <div className={v.thirst < 25 ? 'text-[#e06a58]' : 'text-[#6da7bd]'}>{Math.round(v.thirst)}%</div>
            </div>
            <div>
              <div className="text-[9px] uppercase text-[#857e72]">Temp</div>
              <div className={v.temperature < 34.8 ? 'text-[#6da7bd]' : 'text-[#ece6da]'}>
                {v.temperature.toFixed(1)}°
              </div>
            </div>
          </div>

          {(v.bleeding || snap.player.inShelter || snap.player.crouching || snap.combat.stealthDetected) && (
            <div className="mt-1.5 pt-1.5 border-t border-[#ece6da]/10 flex flex-wrap gap-x-2 text-[10px] uppercase tracking-wider">
              {v.bleeding && <span className="text-[#e06a58]">Bleeding</span>}
              {snap.player.inShelter && <span className="text-[#7dbb7a]">Sheltered</span>}
              {snap.player.crouching && (
                <span className={snap.combat.stealthDetected ? 'text-[#e06a58]' : 'text-[#f0a449]'}>
                  {snap.combat.stealthDetected ? 'Detected' : 'Hidden'}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Top-Center: Biome, Clock & Active Objective */}
        <div className="hidden sm:flex flex-col items-center text-center max-w-sm">
          <div className="bg-[#0e1316]/80 border border-[#ece6da]/12 px-4 py-1.5 flex items-center gap-2 text-xs text-[#ece6da]">
            <Compass className="w-3.5 h-3.5 text-[#f0a449]" />
            <span className="font-medium">{snap.world.biomeName}</span>
            <span aria-hidden="true" className="text-[#857e72]">·</span>
            <span className="font-mono-num">Day {snap.world.dayCount} {formatClock(snap.world.timeOfDay)}</span>
            <span aria-hidden="true" className="text-[#857e72]">·</span>
            <span className="text-[#bfb7a7]">{wp.name}</span>
            <span aria-hidden="true" className="text-[#857e72]">·</span>
            <span className="font-mono-num text-[#bfb7a7]">{Math.round(snap.world.ambientTemp)}°C</span>
          </div>
          {snap.activeQuestObjective && (
            <div className="mt-1.5 text-[11px] text-[#f0a449] hud-text-shadow">
              {snap.activeQuestObjective}
            </div>
          )}
          {snap.combat.nearestEnemyName && snap.combat.stealthDetected && (
            <div className="mt-2 bg-[#1a1312]/90 border border-[#c44a3a]/60 px-3 py-1 w-48">
              <div className="flex justify-between text-[10px] text-[#ece6da] mb-0.5">
                <span>{snap.combat.nearestEnemyName}</span>
                <span className="font-mono-num">{Math.round(snap.combat.nearestEnemyHp)}</span>
              </div>
              <div className="h-1 bg-[#2c1f1e]">
                <div
                  className="h-full bg-[#c44a3a]"
                  style={{ width: `${Math.max(0, (snap.combat.nearestEnemyHp / snap.combat.nearestEnemyMaxHp) * 100)}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Top-Right: Minimap & Utility Icon Buttons */}
        <div className="flex flex-col items-end gap-2 pointer-events-auto">
          <div className="flex items-center gap-1">
            <button
              type="button"
              tabIndex={-1}
              aria-label="Toggle Mute"
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleMute();
              }}
              className="w-8 h-8 flex items-center justify-center bg-[#0e1316]/85 border border-[#ece6da]/16 text-[#ece6da] hover:border-[#f0a449]/70 cursor-pointer"
            >
              {snap.settings.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <button
              type="button"
              tabIndex={-1}
              aria-label="Inventory"
              onClick={(e) => {
                e.currentTarget.blur();
                onOpenPanel('inventory');
              }}
              className="w-8 h-8 flex items-center justify-center bg-[#0e1316]/85 border border-[#ece6da]/16 text-[#ece6da] hover:border-[#f0a449]/70 cursor-pointer"
            >
              <Backpack className="w-4 h-4" />
            </button>
            <button
              type="button"
              tabIndex={-1}
              aria-label="World Map"
              onClick={(e) => {
                e.currentTarget.blur();
                onOpenPanel('map');
              }}
              className="w-8 h-8 flex items-center justify-center bg-[#0e1316]/85 border border-[#ece6da]/16 text-[#ece6da] hover:border-[#f0a449]/70 cursor-pointer"
            >
              <MapIcon className="w-4 h-4" />
            </button>
            <button
              type="button"
              tabIndex={-1}
              aria-label="Quests"
              onClick={(e) => {
                e.currentTarget.blur();
                onOpenPanel('quests');
              }}
              className="w-8 h-8 flex items-center justify-center bg-[#0e1316]/85 border border-[#ece6da]/16 text-[#ece6da] hover:border-[#f0a449]/70 cursor-pointer"
            >
              <ScrollText className="w-4 h-4" />
            </button>
            <button
              type="button"
              tabIndex={-1}
              aria-label="Build Menu"
              onClick={(e) => {
                e.currentTarget.blur();
                onOpenPanel('build');
              }}
              className="w-8 h-8 flex items-center justify-center bg-[#0e1316]/85 border border-[#ece6da]/16 text-[#ece6da] hover:border-[#f0a449]/70 cursor-pointer"
            >
              <Hammer className="w-4 h-4" />
            </button>
            <button
              type="button"
              tabIndex={-1}
              aria-label="Pause"
              onClick={(e) => {
                e.currentTarget.blur();
                onTogglePause();
              }}
              className="w-8 h-8 flex items-center justify-center bg-[#0e1316]/85 border border-[#ece6da]/16 text-[#ece6da] hover:border-[#f0a449]/70 cursor-pointer"
            >
              <Pause className="w-4 h-4" />
            </button>
          </div>
          <div className="hidden md:block">
            <MinimapCanvas snap={snap} />
          </div>
        </div>
      </div>

      {/* Bottom Row: Prompts, Hotbar, Event Feed & Optional Touch Controls */}
      <div className="flex flex-col items-center gap-2">
        {/* Contextual [E] Interact Prompt */}
        {snap.interactPrompt && snap.activePanel === 'none' && !snap.buildMode.active && (
          <button
            type="button"
            onClick={() => onAction('interact')}
            className="pointer-events-auto bg-[#12181c]/92 border border-[#f0a449]/70 px-4 py-1.5 text-sm text-[#ece6da] flex items-center gap-2 cursor-pointer"
          >
            <span className="font-mono-num text-xs px-1.5 py-0.5 bg-[#d9822b] text-[#0d1113] font-semibold">
              E
            </span>
            <span>{snap.interactPrompt.label}</span>
          </button>
        )}

        {/* Build Placement Banner */}
        {snap.buildMode.active && (
          <div className="pointer-events-auto bg-[#12181c]/95 border border-[#ece6da]/25 px-4 py-2 flex items-center gap-3 text-xs">
            <span className="font-medium text-[#ece6da]">
              Placing: {STRUCTURE_BLUEPRINTS[snap.buildMode.selectedType]?.name}
            </span>
            <span className={snap.buildMode.valid ? 'text-[#7dbb7a]' : 'text-[#e06a58]'}>
              {snap.buildMode.reason}
            </span>
            <button
              type="button"
              onClick={onConfirmBuild}
              className="px-3 py-1 bg-[#d9822b] text-[#0d1113] font-semibold cursor-pointer"
            >
              Place
            </button>
            <button
              type="button"
              onClick={onCancelBuild}
              className="px-2.5 py-1 bg-[#252e33] text-[#ece6da] cursor-pointer"
            >
              Cancel
            </button>
          </div>
        )}

        {/* Latest 2 compact world event lines */}
        {snap.events.length > 0 && snap.activePanel === 'none' && (
          <div className="hidden md:flex flex-col items-center text-[11px] hud-text-shadow max-w-md text-center">
            {snap.events.slice(0, 1).map((ev) => (
              <span
                key={ev.id}
                className={
                  ev.kind === 'warn'
                    ? 'text-[#e06a58]'
                    : ev.kind === 'quest'
                    ? 'text-[#f0a449]'
                    : ev.kind === 'loot'
                    ? 'text-[#9bd199]'
                    : 'text-[#bfb7a7]'
                }
              >
                {ev.text}
              </span>
            ))}
          </div>
        )}

        <div className="w-full flex items-end justify-between gap-2">
          {/* Mobile Left Virtual D-Pad */}
          {snap.settings.showTouchControls ? (
            <div className="pointer-events-auto grid grid-cols-3 gap-1 w-28 h-28">
              <div />
              <button
                type="button"
                aria-label="Move Forward"
                onTouchStart={() => onTouchMove(0, -1)}
                onTouchEnd={() => onTouchMove(0, 0)}
                onMouseDown={() => onTouchMove(0, -1)}
                onMouseUp={() => onTouchMove(0, 0)}
                className="bg-[#12181c]/80 border border-[#ece6da]/25 text-[#ece6da] text-xs"
              >
                ▲
              </button>
              <div />
              <button
                type="button"
                aria-label="Move Left"
                onTouchStart={() => onTouchMove(-1, 0)}
                onTouchEnd={() => onTouchMove(0, 0)}
                onMouseDown={() => onTouchMove(-1, 0)}
                onMouseUp={() => onTouchMove(0, 0)}
                className="bg-[#12181c]/80 border border-[#ece6da]/25 text-[#ece6da] text-xs"
              >
                ◀
              </button>
              <button
                type="button"
                aria-label="Jump"
                onClick={() => onAction('jump')}
                className="bg-[#1d2529]/85 border border-[#f0a449]/40 text-[#f0a449] text-[10px]"
              >
                Jmp
              </button>
              <button
                type="button"
                aria-label="Move Right"
                onTouchStart={() => onTouchMove(1, 0)}
                onTouchEnd={() => onTouchMove(0, 0)}
                onMouseDown={() => onTouchMove(1, 0)}
                onMouseUp={() => onTouchMove(0, 0)}
                className="bg-[#12181c]/80 border border-[#ece6da]/25 text-[#ece6da] text-xs"
              >
                ▶
              </button>
              <div />
              <button
                type="button"
                aria-label="Move Back"
                onTouchStart={() => onTouchMove(0, 1)}
                onTouchEnd={() => onTouchMove(0, 0)}
                onMouseDown={() => onTouchMove(0, 1)}
                onMouseUp={() => onTouchMove(0, 0)}
                className="bg-[#12181c]/80 border border-[#ece6da]/25 text-[#ece6da] text-xs"
              >
                ▼
              </button>
              <div />
            </div>
          ) : (
            <div className="hidden md:block text-[11px] font-mono-num text-[#ece6da] bg-[#0e1316]/80 border border-[#ece6da]/14 px-2.5 py-1">
              Coins {snap.player.stats.scrapCoins} · Lvl {snap.player.stats.level}
            </div>
          )}

          {/* Hotbar */}
          <div className="pointer-events-auto flex items-center gap-1.5 mx-auto">
            {snap.player.hotbar.map((slot, idx) => {
              const def = slot ? ITEMS[slot.itemId] : null;
              const active = idx === snap.player.equippedSlot;
              return (
                <button
                  key={idx}
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onSelectSlot(idx);
                  }}
                  className={`w-12 h-12 sm:w-14 sm:h-14 relative flex flex-col items-center justify-center p-1 cursor-pointer transition-colors ${
                    active ? 'eclipse-slot-active' : 'eclipse-slot hover:border-[#ece6da]/40'
                  }`}
                >
                  <span className="absolute top-0.5 left-1 text-[9px] font-mono-num text-[#857e72]">
                    {idx + 1}
                  </span>
                  {def && (
                    <>
                      <span
                        className="w-3.5 h-3.5 mb-0.5 block"
                        style={{ backgroundColor: def.color }}
                      />
                      <span className="text-[9px] text-[#ece6da] truncate max-w-full leading-tight">
                        {SHORT_LABEL[def.id] ?? def.name.split(' ')[0]}
                      </span>
                      <span className="absolute bottom-0.5 right-1 text-[9px] font-mono-num text-[#bfb7a7]">
                        {def.magSize ? `${slot?.ammoInMag ?? 0}` : slot?.qty ?? 0}
                      </span>
                    </>
                  )}
                </button>
              );
            })}
          </div>

          {/* Mobile Right Action Buttons OR Desktop Ammo readout */}
          {snap.settings.showTouchControls ? (
            <div className="pointer-events-auto flex flex-col gap-1.5">
              <button
                type="button"
                onClick={() => onAction('attack')}
                className="px-3.5 py-2.5 bg-[#d9822b] text-[#0d1113] font-semibold text-xs"
              >
                Act
              </button>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => onAction('crouch')}
                  className="px-2.5 py-2 bg-[#12181c]/85 border border-[#ece6da]/25 text-[#ece6da] text-[10px]"
                >
                  Crouch
                </button>
                <button
                  type="button"
                  onClick={() => onAction('interact')}
                  className="px-2.5 py-2 bg-[#12181c]/85 border border-[#f0a449]/40 text-[#f0a449] text-[10px]"
                >
                  Use
                </button>
              </div>
            </div>
          ) : (
            <div className="hidden md:flex flex-col items-end font-mono-num text-right bg-[#0e1316]/80 border border-[#ece6da]/14 px-2.5 py-1 min-w-[100px]">
              {equippedDef?.magSize ? (
                <>
                  <div className="text-sm font-semibold text-[#ece6da] leading-tight">
                    {snap.player.reloading ? 'RLD' : `${equipped?.ammoInMag ?? 0}/${ammoTotal}`}
                  </div>
                  <div className="text-[10px] text-[#bfb7a7]">{equippedDef.name}</div>
                </>
              ) : (
                <div className="text-xs text-[#ece6da]">
                  {equippedDef?.name ?? 'Hands'}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
