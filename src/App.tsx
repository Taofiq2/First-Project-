import { useEffect, useRef, useState } from 'react';
import { EclipseWorldEngine } from './game/worldEngine';
import { HudSnapshot } from './game/types';
import { listSaveSlotMetas } from './game/storage';
import { TitleScreen } from './components/TitleScreen';
import { Hud } from './components/Hud';
import { Panels } from './components/Panels';
import { GameOverModal, PauseModal } from './components/StatusModals';

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<EclipseWorldEngine | null>(null);
  const [snap, setSnap] = useState<HudSnapshot | null>(null);
  const [hasSave, setHasSave] = useState(false);

  useEffect(() => {
    setHasSave(listSaveSlotMetas().some((m) => m !== null));
    const el = mountRef.current;
    if (!el) return;

    const engine = new EclipseWorldEngine(el, (nextSnap) => {
      setSnap(nextSnap);
    });
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const engine = engineRef.current;

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#0d1113]">
      {/* Isolated WebGL mount container */}
      <div
        ref={mountRef}
        data-testid="eclipse-canvas"
        className="fixed inset-0 w-full h-full"
      />

      {snap && snap.mode === 'title' && snap.activePanel === 'none' && (
        <TitleScreen
          hasSave={hasSave}
          onPlay={() => engine?.startNewOrResume(false)}
          onOpenSaves={() => engine?.openPanel('saves')}
          onOpenSettings={() => engine?.openPanel('settings')}
          onOpenGdScript={() => engine?.openPanel('gdscript')}
        />
      )}

      {snap && snap.mode === 'playing' && (
        <Hud
          snap={snap}
          onSelectSlot={(idx) => engine?.selectHotbarSlot(idx)}
          onOpenPanel={(panel) => engine?.openPanel(panel)}
          onTogglePause={() => engine?.togglePause()}
          onToggleMute={() => engine?.updateSettings({ muted: !snap.settings.muted })}
          onAction={(action) => engine?.triggerAction(action)}
          onTouchMove={(x, y) => engine?.setTouchMove(x, y)}
          onCancelBuild={() => engine?.toggleBuildMode()}
          onConfirmBuild={() => engine?.placeCurrentStructure()}
        />
      )}

      {snap && snap.activePanel !== 'none' && (
        <Panels
          snap={snap}
          onClose={() => engine?.closePanel()}
          onSwitchPanel={(p) => engine?.openPanel(p)}
          onUseItem={(id) => engine?.useInventoryItem(id)}
          onTransferStorage={(id, dir) => engine?.transferStorage(id, dir)}
          onCraft={(id) => engine?.craftItem(id)}
          onSelectBuild={(t) => engine?.toggleBuildMode(t)}
          onDialogueChoice={(i) => engine?.selectDialogueChoice(i)}
          onTrade={(id, qty, mode) => engine?.executeTrade(id, qty, mode)}
          onSaveSlot={(id) => {
            engine?.saveToSlot(id);
            setHasSave(true);
          }}
          onLoadSlot={(id) => engine?.loadFromSlot(id)}
          onUpdateSettings={(partial) => engine?.updateSettings(partial)}
        />
      )}

      {snap && snap.mode === 'paused' && snap.activePanel === 'none' && (
        <PauseModal
          onResume={() => engine?.togglePause()}
          onSaveLoad={() => engine?.openPanel('saves')}
          onSettings={() => engine?.openPanel('settings')}
          onRestart={() => engine?.startNewOrResume(true)}
          onTitle={() => engine?.returnToTitle()}
        />
      )}

      {snap && snap.mode === 'gameover' && (
        <GameOverModal
          snap={snap}
          onPlayAgain={() => engine?.startNewOrResume(true)}
          onTitle={() => engine?.returnToTitle()}
        />
      )}
    </div>
  );
}
