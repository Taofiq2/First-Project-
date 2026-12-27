import React from 'react';

interface TitleScreenProps {
  hasSave: boolean;
  onPlay: () => void;
  onOpenSaves: () => void;
  onOpenSettings: () => void;
  onOpenGdScript: () => void;
}

export const TitleScreen: React.FC<TitleScreenProps> = ({
  hasSave,
  onPlay,
  onOpenSaves,
  onOpenSettings,
  onOpenGdScript,
}) => {
  return (
    <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-8 md:p-14">
      {/* Subtle left-side scrim for crisp typography over live 3D world */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'linear-gradient(96deg, rgba(11,15,17,0.84) 0%, rgba(11,15,17,0.52) 38%, rgba(11,15,17,0.0) 68%)',
        }}
      />

      <div className="relative z-10 max-w-md pt-6 md:pt-12 pointer-events-auto">
        {/* Custom Inline SVG Title Lockup */}
        <svg
          viewBox="0 0 420 128"
          className="w-[310px] sm:w-[390px] h-auto mb-3"
          role="img"
          aria-label="Project Eclipse"
        >
          <defs>
            <linearGradient id="eclipseRing" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#f0a449" />
              <stop offset="100%" stopColor="#b9631f" />
            </linearGradient>
          </defs>
          {/* Eclipse sun-shadow crest */}
          <circle cx="34" cy="46" r="24" fill="none" stroke="url(#eclipseRing)" strokeWidth="4" />
          <circle cx="41" cy="44" r="20" fill="#0d1113" />
          <line x1="6" y1="46" x2="18" y2="46" stroke="#f0a449" strokeWidth="2.5" />
          <line x1="56" y1="46" x2="66" y2="46" stroke="#f0a449" strokeWidth="2.5" />
          {/* Wordmark */}
          <text
            x="80"
            y="42"
            fill="#bfb7a7"
            fontFamily="Barlow Condensed, sans-serif"
            fontSize="24"
            fontWeight="600"
            letterSpacing="7"
          >
            PROJECT
          </text>
          <text
            x="78"
            y="96"
            fill="#ece6da"
            fontFamily="Barlow Condensed, sans-serif"
            fontSize="68"
            fontWeight="700"
            letterSpacing="4"
          >
            ECLIPSE
          </text>
          <line x1="80" y1="112" x2="368" y2="112" stroke="rgba(240,164,73,0.45)" strokeWidth="1.5" />
        </svg>

        <p className="text-sm text-[#bfb7a7] mb-7 max-w-xs leading-relaxed hud-text-shadow">
          Eighty years after the orbital collapse. Gather, build, bargain, and uncover what silenced the sky.
        </p>

        <div className="flex flex-col items-start gap-2.5 w-52">
          <button
            type="button"
            data-start="true"
            onClick={onPlay}
            className="w-full py-3 px-6 bg-[#d9822b] hover:bg-[#e5923d] text-[#0d1113] font-display font-bold text-xl tracking-wider uppercase transition-colors cursor-pointer"
          >
            Play
          </button>
          {hasSave && (
            <button
              type="button"
              onClick={onOpenSaves}
              className="w-full py-2.5 px-5 bg-[#151c20]/90 hover:bg-[#1f292f] text-[#ece6da] border border-[#ece6da]/20 text-sm font-medium tracking-wide transition-colors cursor-pointer"
            >
              Load Save
            </button>
          )}
          <button
            type="button"
            onClick={onOpenSettings}
            className="w-full py-2 px-5 bg-[#151c20]/75 hover:bg-[#1f292f] text-[#bfb7a7] hover:text-[#ece6da] border border-[#ece6da]/14 text-sm tracking-wide transition-colors cursor-pointer"
          >
            Settings
          </button>
          <button
            type="button"
            onClick={onOpenGdScript}
            className="w-full py-2 px-5 bg-[#151c20]/65 hover:bg-[#1f292f] text-[#bfb7a7] hover:text-[#ece6da] border border-[#ece6da]/12 text-xs tracking-wide transition-colors cursor-pointer"
          >
            GDScript Source
          </button>
        </div>
      </div>

      {/* Single borderless bottom control hint line */}
      <div className="relative z-10 text-xs text-[#ece6da] tracking-wide hud-text-shadow">
        WASD Move · Shift Sprint · C Crouch · Space Jump · Click Attack · E Interact · I Inventory · B Build · M Map · Esc Pause
      </div>
    </div>
  );
};
