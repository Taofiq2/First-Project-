import React from 'react';
import { HudSnapshot } from '../game/types';

interface PauseModalProps {
  onResume: () => void;
  onSaveLoad: () => void;
  onSettings: () => void;
  onRestart: () => void;
  onTitle: () => void;
}

export const PauseModal: React.FC<PauseModalProps> = ({
  onResume,
  onSaveLoad,
  onSettings,
  onRestart,
  onTitle,
}) => {
  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#090c0e]/78 p-4">
      <div className="eclipse-panel w-full max-w-sm p-6 flex flex-col gap-3">
        <h2 className="font-display text-3xl font-bold tracking-wider text-[#ece6da] uppercase text-center mb-1">
          Paused
        </h2>
        <button
          type="button"
          onClick={onResume}
          className="w-full py-2.5 bg-[#d9822b] hover:bg-[#e5923d] text-[#0d1113] font-semibold text-sm cursor-pointer"
        >
          Resume
        </button>
        <button
          type="button"
          onClick={onSaveLoad}
          className="w-full py-2.5 bg-[#1e272c] hover:bg-[#273238] text-[#ece6da] border border-[#ece6da]/15 text-sm cursor-pointer"
        >
          Save / Load
        </button>
        <button
          type="button"
          onClick={onSettings}
          className="w-full py-2.5 bg-[#1e272c] hover:bg-[#273238] text-[#ece6da] border border-[#ece6da]/15 text-sm cursor-pointer"
        >
          Settings
        </button>
        <button
          type="button"
          onClick={onRestart}
          className="w-full py-2.5 bg-[#1e272c] hover:bg-[#273238] text-[#ece6da] border border-[#ece6da]/15 text-sm cursor-pointer"
        >
          Restart
        </button>
        <button
          type="button"
          onClick={onTitle}
          className="w-full py-2 bg-transparent hover:bg-[#1e272c] text-[#bfb7a7] text-sm cursor-pointer"
        >
          Return to Title
        </button>
      </div>
    </div>
  );
};

interface GameOverModalProps {
  snap: HudSnapshot;
  onPlayAgain: () => void;
  onTitle: () => void;
}

export const GameOverModal: React.FC<GameOverModalProps> = ({ snap, onPlayAgain, onTitle }) => {
  const ending = snap.ending;
  const isVictory = ending?.outcome === 'victory';

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#090c0e]/84 p-4">
      <div className="eclipse-panel w-full max-w-md p-7 text-center">
        <div
          className={`text-xs uppercase tracking-[0.2em] mb-1 ${
            isVictory ? 'text-[#f0a449]' : 'text-[#e06a58]'
          }`}
        >
          {isVictory ? 'Ending Reached' : 'Defeat'}
        </div>
        <h2 className="font-display text-4xl font-bold tracking-wide text-[#ece6da] uppercase mb-2">
          {ending?.title ?? 'Signal Lost'}
        </h2>
        <p className="text-sm text-[#bfb7a7] mb-6 leading-relaxed">{ending?.subtitle}</p>

        <div className="grid grid-cols-3 gap-3 mb-6 border-y border-[#ece6da]/12 py-4 font-mono-num">
          <div>
            <div className="text-[10px] uppercase text-[#857e72]">Days</div>
            <div className="text-xl text-[#ece6da]">{snap.world.dayCount}</div>
          </div>
          <div>
            <div className="text-[10px] uppercase text-[#857e72]">Hostiles</div>
            <div className="text-xl text-[#ece6da]">{snap.player.stats.kills}</div>
          </div>
          <div>
            <div className="text-[10px] uppercase text-[#857e72]">Level</div>
            <div className="text-xl text-[#ece6da]">{snap.player.stats.level}</div>
          </div>
        </div>

        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            data-start="true"
            onClick={onPlayAgain}
            className="w-full py-2.5 bg-[#d9822b] hover:bg-[#e5923d] text-[#0d1113] font-semibold text-sm cursor-pointer"
          >
            Play Again
          </button>
          <button
            type="button"
            onClick={onTitle}
            className="w-full py-2 bg-[#1e272c] hover:bg-[#273238] text-[#bfb7a7] text-sm cursor-pointer"
          >
            Title Screen
          </button>
        </div>
      </div>
    </div>
  );
};
