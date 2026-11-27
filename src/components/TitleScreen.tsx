import { Mic, Play, Volume2 } from 'lucide-react';
import { useState } from 'react';
import { AIRCRAFT_LIST } from '../game/aircraftDefs';
import { MAYA_PORTRAIT_URL } from '../game/dialogue';
import type { AircraftId } from '../game/types';

interface TitleScreenProps {
  selectedAircraft: AircraftId;
  onSelectAircraft: (id: AircraftId) => void;
  onMeetMaya: () => void;
  onQuickTakeOff: () => void;
}

export function TitleScreen({
  selectedAircraft,
  onSelectAircraft,
  onMeetMaya,
  onQuickTakeOff,
}: TitleScreenProps) {
  const [portraitFailed, setPortraitFailed] = useState(false);
  const activeSpec = AIRCRAFT_LIST.find((a) => a.id === selectedAircraft) ?? AIRCRAFT_LIST[1];

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-start p-4 sm:p-8 lg:p-10 pointer-events-none bg-gradient-to-r from-black/85 via-black/48 to-transparent">
      <div className="pointer-events-auto w-full max-w-[600px]">
        {/* GTA Comic-Panel Top Collage: Wordmark Block + Maya Character Panel */}
        <div className="grid grid-cols-1 sm:grid-cols-[1.35fr_0.9fr] gap-2.5">
          {/* Left Comic Panel: Iconic Stacked GTA Wordmark */}
          <div className="gta-panel-frame bg-black/90 flex flex-col justify-between overflow-hidden">
            {/* Vice / Leonida Sunset Top Stripe */}
            <div className="h-2 w-full bg-gradient-to-r from-[#ff4d8d] via-[#fb923c] to-[#facc15]" />

            <div className="px-5 py-4">
              <div className="flex items-center justify-between text-[11px] font-display font-bold tracking-[0.2em] text-[#facc15] uppercase">
                <span>SOLARA BAY</span>
                <span className="text-[#ff6fa5]">OPEN-SKY SANDBOX</span>
              </div>

              <h1 className="mt-1.5 gta-wordmark text-6xl sm:text-7xl leading-[0.88] uppercase text-white tracking-wide">
                <span className="block">VICE</span>
                <span className="block text-[#ff6fa5]">SKIES</span>
              </h1>

              <p className="mt-3 text-xs sm:text-[13px] text-zinc-200 leading-snug">
                Talk live with Maya Vega on Solara Strip, boost a getaway plane down Runway 27, and outrun 5-star aerial pursuits through shifting coastal weather.
              </p>
            </div>

            <div className="px-5 py-2 bg-zinc-950 border-t border-white/10 flex items-center justify-between text-[11px] font-display font-bold tracking-wider uppercase text-zinc-300">
              <span className="inline-flex items-center gap-1.5 text-[#facc15]">
                <Volume2 className="w-3.5 h-3.5" />
                VOICED CO-PILOT COMMS
              </span>
              <span className="text-zinc-400">4 AIRCRAFT · 5★ HEAT</span>
            </div>
          </div>

          {/* Right Comic Panel: Stylized GTA Character Art — Maya Vega */}
          <div className="gta-panel-frame relative bg-zinc-950 overflow-hidden min-h-[210px] sm:min-h-0 flex flex-col">
            <div className="relative flex-1 bg-zinc-900 overflow-hidden">
              {!portraitFailed ? (
                <img
                  src={MAYA_PORTRAIT_URL}
                  alt="Maya Vega, getaway co-pilot"
                  referrerPolicy="no-referrer"
                  onError={() => setPortraitFailed(true)}
                  className="w-full h-full object-cover object-top"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#e11d74] to-[#f59e0b] font-gta text-5xl text-white">
                  MV
                </div>
              )}
              <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black via-black/70 to-transparent" />
              <div className="absolute bottom-2 left-3 right-3">
                <div className="font-gta text-2xl leading-none uppercase text-white gta-text-shadow">
                  MAYA VEGA
                </div>
                <div className="mt-0.5 text-[10px] font-display font-bold tracking-[0.16em] uppercase text-[#facc15]">
                  OUTLAW CO-PILOT · LIVE AUDIO
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Classic GTA V Sharp-Cornered Menu: Starter Fleet Selector */}
        <div className="mt-2.5 gta-panel-frame bg-black/90 overflow-hidden">
          <div className="px-4 py-1.5 bg-gradient-to-r from-[#18181b] to-[#09090b] border-b border-white/15 flex items-center justify-between">
            <span className="font-display text-sm font-extrabold tracking-[0.14em] uppercase text-white">
              SOLARA STRIP HANGAR — SELECT AIRCRAFT
            </span>
            <span className="font-mono-tabular text-[11px] text-[#facc15]">
              {activeSpec.hotkey} / 4
            </span>
          </div>

          <div className="grid grid-cols-2 divide-x divide-y divide-white/10">
            {AIRCRAFT_LIST.map((ac) => {
              const selected = ac.id === selectedAircraft;
              return (
                <button
                  key={ac.id}
                  type="button"
                  onClick={() => onSelectAircraft(ac.id)}
                  className={`text-left px-3.5 py-2.5 transition-colors cursor-pointer ${
                    selected
                      ? 'bg-white text-black'
                      : 'bg-black/85 text-zinc-100 hover:bg-white hover:text-black'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-lg font-extrabold uppercase tracking-wide leading-none">
                      {ac.hotkey}. {ac.name}
                    </span>
                    <span
                      className={`text-[10px] font-mono-tabular uppercase font-bold ${
                        selected ? 'text-black/75' : 'text-[#facc15]'
                      }`}
                    >
                      {ac.role.split(' ')[0]}
                    </span>
                  </div>
                  <div
                    className={`mt-1 text-[11px] leading-tight truncate ${
                      selected ? 'text-black/80 font-medium' : 'text-zinc-400'
                    }`}
                  >
                    {ac.role}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="px-4 py-2 bg-zinc-950/95 border-t border-white/10 text-xs text-zinc-300 leading-snug">
            {activeSpec.summary}
          </div>
        </div>

        {/* GTA Sharp Primary Action Strip */}
        <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-[1.45fr_0.85fr] gap-2.5">
          <button
            type="button"
            onClick={onMeetMaya}
            className="gta-panel-frame gta-menu-row-highlight flex items-center justify-center gap-2.5 px-5 py-3 font-gta text-2xl tracking-wider uppercase cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white whitespace-nowrap"
          >
            <Mic className="w-5 h-5 stroke-[2.5]" />
            MEET MAYA &amp; STEAL A PLANE
          </button>

          <button
            type="button"
            onClick={onQuickTakeOff}
            className="gta-panel-frame gta-menu-row flex items-center justify-center gap-2 px-4 py-3 font-display text-base font-extrabold tracking-[0.12em] uppercase cursor-pointer whitespace-nowrap"
          >
            <Play className="w-4 h-4 fill-current" />
            QUICK AIR-START
          </button>
        </div>

        {/* Authentic GTA V Keycap Help Strip */}
        <div className="mt-2.5 bg-black/85 border-l-[3px] border-[#facc15] px-3.5 py-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-zinc-200">
          <span>
            <span className="gta-keycap">WASD</span> Fly
          </span>
          <span>
            <span className="gta-keycap">SHIFT</span> Boost
          </span>
          <span>
            <span className="gta-keycap">T</span> Talk to Maya
          </span>
          <span>
            <span className="gta-keycap">SPACE</span>/<span className="gta-keycap">F</span> Weapons
          </span>
          <span>
            <span className="gta-keycap">V</span> Weather
          </span>
        </div>
      </div>
    </div>
  );
}
