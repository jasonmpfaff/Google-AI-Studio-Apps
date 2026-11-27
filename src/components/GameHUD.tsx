import { useEffect, useState } from 'react';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  Cloud,
  CloudRain,
  Gauge,
  HelpCircle,
  Mic,
  Radio,
  RotateCcw,
  Siren,
  Sun,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AIRCRAFT_LIST } from '../game/aircraftDefs';
import type { MayaVoiceState } from '../game/mayaVoice';
import type { AircraftId, HudSnapshot, MissionType, TimeOfDay } from '../game/types';
import { MissionResultScreen } from './MissionResultScreen';
import { ObjectiveLog } from './ObjectiveLog';
import { RadarMinimap } from './RadarMinimap';

interface GameHUDProps {
  hud: HudSnapshot;
  dockOpen: boolean;
  onToggleDock: () => void;
  onSelectAircraft: (id: AircraftId) => void;
  onStartMission: (type: MissionType) => void;
  onSetTimeOfDay: (tod: TimeOfDay) => void;
  onCycleWeather: () => void;
  onCycleRadio: () => void;
  onCycleCamera: () => void;
  invertPitch: boolean;
  onToggleInvertPitch: () => void;
  muted: boolean;
  onToggleMute: () => void;
  onRespawn: () => void;
  onTriggerWanted: () => void;
  onTogglePartnerChat: () => void;
  partnerChatOpen: boolean;
  onFullThrottleTakeoff: () => void;
  onDismissMissionResult: () => void;
  onRetryMission: () => void;
  voiceState: MayaVoiceState;
}

const MISSIONS: Array<{ id: MissionType; label: string }> = [
  { id: 'freeroam', label: 'Free Roam' },
  { id: 'stunt_rings', label: 'Stunt Rings' },
  { id: 'smuggler_drop', label: 'Air-Drop' },
  { id: 'sky_bounty', label: 'Sky Bounty' },
];

const TIMES: Array<{ id: TimeOfDay; label: string }> = [
  { id: 'sunset', label: 'Sunset' },
  { id: 'noon', label: 'Noon' },
  { id: 'night', label: 'Night' },
];

export function GameHUD({
  hud,
  dockOpen,
  onToggleDock,
  onSelectAircraft,
  onStartMission,
  onSetTimeOfDay,
  onCycleWeather,
  onCycleRadio,
  onCycleCamera,
  invertPitch,
  onToggleInvertPitch,
  muted,
  onToggleMute,
  onRespawn,
  onTriggerWanted,
  onTogglePartnerChat,
  partnerChatOpen,
  onFullThrottleTakeoff,
  onDismissMissionResult,
  onRetryMission,
  voiceState,
}: GameHUDProps) {
  const [showControls, setShowControls] = useState(false);
  const [showRadioToast, setShowRadioToast] = useState(false);

  useEffect(() => {
    if (hud.radio.switchSeq <= 0) return;
    setShowRadioToast(true);
    const t = window.setTimeout(() => setShowRadioToast(false), 2600);
    return () => window.clearTimeout(t);
  }, [hud.radio.switchSeq]);

  const radioShortLabel =
    hud.radio.id === 'vice_wave'
      ? '84.5 RAVE'
      : hud.radio.id === 'solara_bounce'
        ? '102.5 BASS'
        : hud.radio.id === 'palm_sunset'
          ? '96.3 TECHNO'
          : hud.radio.id === 'heist_pulse'
            ? '99.1 D&B'
            : 'RADIO OFF';

  const formattedCash = `$${hud.cash.toLocaleString('en-US')}`;
  const bannerColorClass =
    hud.banner?.tone === 'red'
      ? 'text-[#e13b3b]'
      : hud.banner?.tone === 'green'
        ? 'text-[#57a65a]'
        : hud.banner?.tone === 'cyan'
          ? 'text-[#38bdf8]'
          : 'text-[#facc15]';

  const isMajorBanner =
    hud.banner &&
    (/PASSED|CLEARED|STOLEN|LOCKDOWN|AIRCRAFT SWIPED|SPOOFED/i.test(hud.banner.title));

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-4 sm:p-5">
      {/* Center Aviation Crosshair (Flying only) */}
      {!hud.wasted && !hud.missionResult && hud.phase === 'flying' && (
        <div className="pointer-events-none fixed inset-0 flex items-center justify-center">
          <div className="relative w-8 h-8 opacity-75">
            <div className="absolute left-1/2 top-0 -translate-x-1/2 w-[1.5px] h-2 bg-white shadow-[0_0_2px_#000]" />
            <div className="absolute left-1/2 bottom-0 -translate-x-1/2 w-[1.5px] h-2 bg-white shadow-[0_0_2px_#000]" />
            <div className="absolute top-1/2 left-0 -translate-y-1/2 h-[1.5px] w-2 bg-white shadow-[0_0_2px_#000]" />
            <div className="absolute top-1/2 right-0 -translate-y-1/2 h-[1.5px] w-2 bg-white shadow-[0_0_2px_#000]" />
            <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-1 h-1 bg-[#facc15]" />
          </div>
        </div>
      )}

      {/* Active Target Missile Lock Diamond */}
      {!hud.wasted && hud.lockedScreenPos && (
        <div
          className="pointer-events-none fixed -translate-x-1/2 -translate-y-1/2"
          style={{
            left: `${hud.lockedScreenPos.x}%`,
            top: `${hud.lockedScreenPos.y}%`,
          }}
        >
          <div
            className={`w-10 h-10 border-2 rotate-45 ${
              hud.missileReady ? 'border-[#e13b3b]' : 'border-[#facc15]'
            }`}
          />
          <div className="mt-2 text-center text-[11px] font-mono-tabular font-bold tracking-wide text-[#e13b3b] gta-subtitle whitespace-nowrap">
            {hud.missileReady ? 'LOCK [F]' : 'RELOADING'} · {hud.lockedTargetName}
          </div>
        </div>
      )}

      {/* TOP ROW: Iconic GTA V Top-Left Help/Mission Box + Top-Right Wanted Stars & Green Cash */}
      <div className="flex items-start justify-between gap-4">
        {/* Top-Left: Classic GTA V Sharp Translucent Black Help & Objective Box */}
        <div className="w-[min(336px,60vw)] bg-black/82 border-l-[3px] border-[#facc15] px-3.5 py-2.5 shadow-[0_6px_18px_rgba(0,0,0,0.65)]">
          <div className="flex items-center justify-between gap-2">
            <span className="font-display text-sm font-extrabold tracking-[0.12em] uppercase text-[#facc15] leading-none">
              {hud.mission.label}
            </span>
            <div className="flex items-center gap-2 text-[11px] font-mono-tabular text-zinc-200">
              {hud.mission.timeRemaining !== null && (
                <span className="text-white font-bold">{hud.mission.timeRemaining}s</span>
              )}
              {hud.mission.distanceToTarget !== null && (
                <span>{hud.mission.distanceToTarget}m</span>
              )}
              <span className={hud.rainIntensity > 0.25 ? 'text-sky-300' : 'text-zinc-300'}>
                {hud.weatherLabel}
              </span>
            </div>
          </div>

          <p className="mt-1 text-xs text-white leading-snug">
            {hud.mission.objectiveText}
          </p>

          <div className="mt-1.5 pt-1.5 border-t border-white/10 text-[11px] text-zinc-300 leading-snug">
            Press <span className="gta-keycap">T</span> Maya ·{' '}
            <span className="gta-keycap">N</span> Radio ·{' '}
            <span className="gta-keycap">V</span> Wx ·{' '}
            <span className="gta-keycap">M</span> Missions
            {hud.visibilityMeters < 1500 && (
              <span className="ml-1.5 font-mono-tabular text-sky-300">
                (Vis {hud.visibilityMeters}m)
              </span>
            )}
          </div>
        </div>

        {/* Classic GTA FM Radio Station Switch Toast (Top Center) */}
        {showRadioToast && !hud.wasted && !hud.missionResult && (
          <div
            className="pointer-events-none fixed top-5 left-1/2 -translate-x-1/2 z-30 bg-black/92 border-2 border-black shadow-[0_10px_28px_rgba(0,0,0,0.85)] min-w-[260px]"
            style={{ borderTopColor: hud.radio.accentHex, borderTopWidth: '3px' }}
          >
            <div className="px-4 py-2.5 flex items-center gap-3">
              <div
                className="w-10 h-10 flex items-center justify-center shrink-0 text-black font-gta text-sm"
                style={{ backgroundColor: hud.radio.accentHex }}
              >
                <Radio className="w-5 h-5 stroke-[2.4]" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-[11px] font-mono-tabular font-bold uppercase tracking-wider text-zinc-300">
                  <span style={{ color: hud.radio.accentHex }}>{hud.radio.freq}</span>
                  <span aria-hidden="true">·</span>
                  <span>{hud.radio.genre}</span>
                </div>
                <div className="font-gta text-2xl leading-none uppercase text-white tracking-wide mt-0.5">
                  {hud.radio.name}
                </div>
                <div className="text-[11px] text-zinc-300 font-semibold truncate mt-0.5">
                  {hud.radio.track}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Top-Right: Authentic GTA V Wanted Stars + Thick-Outlined Green Cash + Weapon/Voice Line */}
        <div className="flex flex-col items-end text-right">
          {/* 5-Star Wanted Row */}
          <div className="flex items-center gap-1" aria-label={`Wanted level ${hud.wantedLevel} out of 5`}>
            {[1, 2, 3, 4, 5].map((star) => {
              const active = star <= hud.wantedLevel;
              const colorClass = !active
                ? 'text-black/55 stroke-white/35'
                : hud.evading
                  ? 'text-zinc-300 stroke-black'
                  : star % 2 === 0
                    ? 'text-[#3b82f6] stroke-black'
                    : 'text-[#e13b3b] stroke-black';
              return (
                <svg
                  key={star}
                  viewBox="0 0 24 24"
                  className={`w-7 h-7 drop-shadow-[0_2px_2px_rgba(0,0,0,0.95)] ${colorClass}`}
                  fill="currentColor"
                  strokeWidth="1.8"
                >
                  <path d="M12 2.4l2.92 5.92 6.53.95-4.72 4.6 1.11 6.5L12 17.3l-5.84 3.07 1.11-6.5-4.72-4.6 6.53-.95L12 2.4z" />
                </svg>
              );
            })}
          </div>

          {/* Evading / Restricted Warning */}
          {hud.wantedLevel > 0 && (
            <div className="mt-1 font-display text-xs font-extrabold tracking-[0.14em] uppercase gta-subtitle">
              <span className={hud.evading ? 'text-[#38bdf8]' : 'text-[#e13b3b]'}>
                {hud.inRestrictedZone
                  ? 'RESTRICTED AIRSPACE — FORT SOLARA'
                  : hud.evading
                    ? `EVADING PURSUIT ${Math.round(hud.evadeProgress * 100)}%`
                    : `${hud.pursuerCount} LSPD AIR UNITS PURSUING`}
              </span>
            </div>
          )}

          {/* Classic GTA Thick-Outlined Green Cash Display */}
          <div className="mt-1 gta-cash-stroke text-4xl leading-none text-[#57a65a] tracking-wide">
            {formattedCash}
          </div>

          {/* Aircraft & Ordnance Corner Strip */}
          <div className="mt-1.5 flex items-center gap-2 text-xs font-display font-bold tracking-wider uppercase text-white gta-subtitle">
            <span>{hud.aircraftName}</span>
            <span className="text-zinc-400">·</span>
            <span className="font-mono-tabular text-[11px] text-[#facc15]">
              {hud.missileReady
                ? 'MISSILE [F]'
                : hud.missileCooldownRatio > 0
                  ? `RELOAD ${Math.round(hud.missileCooldownRatio * 100)}%`
                  : 'CANNONS'}
            </span>
          </div>

          {/* Compact Maya Live Voice Indicator when she speaks over cockpit comms */}
          {voiceState.status === 'speaking' && !partnerChatOpen && (
            <div className="mt-1.5 inline-flex items-center gap-2 bg-black/82 border-r-[3px] border-[#ff5e94] px-2.5 py-1">
              <span className="font-display text-[11px] font-extrabold tracking-[0.14em] uppercase text-[#ff6fa5]">
                MAYA · CH 09
              </span>
              <div className="flex items-end gap-[2px] h-3">
                {[0.55, 0.95, 0.75, 1.0].map((m, i) => (
                  <div
                    key={i}
                    className="w-[3px] bg-[#facc15] transition-[height] duration-75"
                    style={{ height: `${Math.max(20, Math.min(100, Math.round(voiceState.level * m * 100)))}%` }}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* CLASSIC GTA MISSION START SLIDE-IN OBJECTIVE LOG (Right Edge) */}
      <ObjectiveLog
        mission={hud.mission}
        aircraftId={hud.aircraftId}
        wasted={hud.wasted}
        phase={hud.phase}
        playerX={hud.playerX}
        playerZ={hud.playerZ}
        playerHeading={hud.playerHeading}
        blips={hud.blips}
      />

      {/* RUNWAY 27 TAKEOFF ROLL OVERLAY (Sharp GTA Style) */}
      {hud.phase === 'takeoff' && !hud.wasted && (
        <div className="pointer-events-auto fixed left-1/2 bottom-28 -translate-x-1/2 w-[min(450px,92vw)] gta-panel-frame bg-black/92 px-4 py-3">
          <div className="flex items-center justify-between text-xs font-display font-extrabold tracking-[0.14em] uppercase text-[#facc15]">
            <span className="inline-flex items-center gap-1.5">
              <Gauge className="w-4 h-4" />
              RUNWAY 27 TAKEOFF ROLL
            </span>
            <span className="font-mono-tabular text-white">{hud.speedKnots} KTS</span>
          </div>
          <div className="mt-2 h-2.5 w-full bg-zinc-800 overflow-hidden">
            <div
              className="h-full bg-[#facc15] transition-[width] duration-75"
              style={{ width: `${Math.round(hud.takeoffProgress * 100)}%` }}
            />
          </div>
          <div className="mt-2.5 flex items-center justify-between gap-2 text-xs text-zinc-200">
            <span>
              {hud.takeoffProgress >= 0.68 ? (
                <>
                  V1 Reached — Pull <span className="gta-keycap">S</span> to lift off!
                </>
              ) : (
                <>
                  Hold <span className="gta-keycap">SHIFT</span> / <span className="gta-keycap">W</span> for full throttle
                </>
              )}
            </span>
            <button
              type="button"
              onClick={onFullThrottleTakeoff}
              className="px-3 py-1 bg-[#facc15] hover:bg-white text-black font-display font-extrabold tracking-wider uppercase text-xs cursor-pointer whitespace-nowrap shrink-0"
            >
              FULL THROTTLE
            </button>
          </div>
        </div>
      )}

      {/* AUTHENTIC ROCKSTAR LOWER-THIRD SUBTITLES (Clean Outlined Text, Zero Box Clutter) */}
      {!hud.wasted && !partnerChatOpen && hud.phase !== 'tarmac' && hud.partnerSubtitle && (
        <div className="pointer-events-none fixed left-1/2 bottom-[84px] -translate-x-1/2 max-w-2xl px-6 text-center">
          <p className="text-base sm:text-[17px] font-semibold text-white leading-snug gta-subtitle">
            <span className="text-[#facc15] font-bold mr-1.5">Maya:</span>
            {hud.partnerSubtitle}
          </p>
        </div>
      )}

      {/* ICONIC GTA FULL-WIDTH HORIZONTAL BANNER (Stunt / Heist / Radar Alert) */}
      {!hud.wasted && !hud.missionResult && hud.banner && (
        <div
          className={`pointer-events-none fixed left-0 right-0 top-[15%] text-center px-6 ${
            isMajorBanner ? 'bg-black/72 border-y border-white/15 py-4' : 'py-1'
          }`}
        >
          <div
            className={`gta-banner-title text-5xl sm:text-6xl uppercase leading-none tracking-wide ${bannerColorClass}`}
          >
            {hud.banner.title}
          </div>
          {hud.banner.subtitle && (
            <div className="mt-1.5 font-display text-base sm:text-lg font-bold tracking-wider uppercase text-white gta-subtitle">
              {hud.banner.subtitle}
            </div>
          )}
        </div>
      )}

      {/* CLASSIC GTA MISSION COMPLETE / MISSION FAILED TRANSITION OVERLAY */}
      <MissionResultScreen
        result={hud.missionResult}
        totalCash={hud.cash}
        totalRp={hud.score}
        wasWasted={hud.wasted}
        onContinue={onDismissMissionResult}
        onRetry={onRetryMission}
      />

      {/* ICONIC GTA WASTED FULL-WIDTH HORIZONTAL BAND (Free-Roam crash only) */}
      {hud.wasted && !hud.missionResult && (
        <div className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-black/45">
          <div className="w-full bg-black/82 border-y-2 border-white/15 py-9 px-6 text-center shadow-2xl">
            <div className="gta-banner-title text-7xl sm:text-8xl uppercase tracking-wider text-[#e13b3b] leading-none">
              WASTED
            </div>
            <p className="mt-2 font-display text-lg font-bold tracking-[0.14em] uppercase text-zinc-100 gta-subtitle">
              {hud.wastedReason}
            </p>
            <div className="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-zinc-300 font-mono-tabular">
              <span>CASH KEPT: ${hud.cash.toLocaleString()}</span>
              <span aria-hidden="true">·</span>
              <span>STUNTS: {hud.stuntsCompleted}</span>
              <span aria-hidden="true">·</span>
              <span>UNITS DOWNED: {hud.pursuersDestroyed}</span>
            </div>
            <button
              type="button"
              onClick={onRespawn}
              className="mt-6 inline-flex items-center gap-2 px-7 py-2.5 bg-white hover:bg-[#facc15] text-black font-gta text-xl tracking-wider uppercase transition-colors cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-4 h-4 stroke-[2.5]" />
              RESPAWN AT SOLARA STRIP [ENTER]
            </button>
          </div>
        </div>
      )}

      {/* BOTTOM ROW: GTA V Bottom-Left Radar + Sharp Collapsible Bottom-Center Dock */}
      <div className="flex items-end justify-between gap-4">
        <RadarMinimap
          playerX={hud.playerX}
          playerZ={hud.playerZ}
          playerHeading={hud.playerHeading}
          blips={hud.blips}
          wantedLevel={hud.wantedLevel}
          health={hud.health}
          maxHealth={hud.maxHealth}
          boost={hud.boost}
          partnerBond={hud.partnerBond}
          speedKnots={hud.speedKnots}
          altitudeFt={hud.altitudeFt}
        />

        {/* Sharp GTA-Styled Collapsible Unified Bottom Dock */}
        <div className="pointer-events-auto fixed bottom-4 left-1/2 -translate-x-1/2 flex flex-col items-center max-w-[94vw] z-20">
          {showControls && dockOpen && (
            <div className="mb-1.5 w-full max-w-[660px] gta-panel-frame bg-black/94 px-4 py-3 text-xs text-zinc-200">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-1.5">
                <div><span className="gta-keycap">W</span>/<span className="gta-keycap">S</span> Pitch Down / Up</div>
                <div><span className="gta-keycap">A</span>/<span className="gta-keycap">D</span> Bank &amp; Turn</div>
                <div><span className="gta-keycap">Q</span>/<span className="gta-keycap">E</span> Rudder Yaw</div>
                <div><span className="gta-keycap">SHIFT</span>/<span className="gta-keycap">X</span> Boost / Brake</div>
                <div><span className="gta-keycap">SPACE</span> Autocannons</div>
                <div><span className="gta-keycap">F</span> Homing Missile</div>
                <div><span className="gta-keycap">1–4</span> Switch Aircraft</div>
                <div><span className="gta-keycap">T</span>/<span className="gta-keycap">M</span>/<span className="gta-keycap">V</span> Maya / Mission / Wx</div>
                <div><span className="gta-keycap">N</span> FM Radio · <span className="gta-keycap">O</span> Objective Log</div>
              </div>
            </div>
          )}

          {/* Collapse / Expand Tab */}
          <button
            type="button"
            onClick={onToggleDock}
            className="inline-flex items-center gap-1.5 px-3 py-0.5 bg-black/90 border-2 border-b-0 border-black text-[11px] font-display font-bold tracking-[0.14em] uppercase text-zinc-300 hover:bg-white hover:text-black transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {dockOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
            {dockOpen ? 'HIDE CONTROLS [H]' : 'SHOW CONTROLS [H]'}
          </button>

          {dockOpen && (
            <div className="flex flex-wrap items-center justify-center gap-1 bg-black/92 border-2 border-black px-2 py-1.5 shadow-[0_8px_24px_rgba(0,0,0,0.85)]">
              {/* Aircraft Switcher */}
              <div className="flex items-center gap-0.5 pr-2 border-r border-white/15">
                {AIRCRAFT_LIST.map((ac) => {
                  const active = hud.aircraftId === ac.id;
                  const shortLabel =
                    ac.id === 'dodo'
                      ? 'Cub'
                      : ac.id === 'maverick'
                        ? 'Mallard'
                        : ac.id === 'hydra'
                          ? 'Hydra-X'
                          : 'Hauler';
                  return (
                    <button
                      key={ac.id}
                      type="button"
                      onClick={() => onSelectAircraft(ac.id)}
                      title={`${ac.name} (${ac.role})`}
                      className={`px-2 py-1 text-xs font-display font-extrabold tracking-wider uppercase transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-white text-black'
                          : 'bg-zinc-900 text-zinc-200 hover:bg-white hover:text-black'
                      }`}
                    >
                      {ac.hotkey}. {shortLabel}
                    </button>
                  );
                })}
              </div>

              {/* Mission Selector */}
              <div className="flex items-center gap-0.5 pr-2 border-r border-white/15">
                {MISSIONS.map((m) => {
                  const active = hud.mission.type === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onStartMission(m.id)}
                      className={`px-2 py-1 text-xs font-display font-bold tracking-wider uppercase transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-[#57a65a] text-black font-extrabold'
                          : 'bg-zinc-900 text-zinc-300 hover:bg-white hover:text-black'
                      }`}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>

              {/* Time of Day & Weather */}
              <div className="flex items-center gap-0.5 pr-2 border-r border-white/15">
                {TIMES.map((t) => {
                  const active = hud.timeOfDay === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => onSetTimeOfDay(t.id)}
                      className={`px-2 py-1 text-xs font-display font-bold tracking-wider uppercase transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-[#facc15] text-black font-extrabold'
                          : 'bg-zinc-900 text-zinc-300 hover:bg-white hover:text-black'
                      }`}
                    >
                      {t.label}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={onCycleWeather}
                  title="Cycle Weather Mode (V)"
                  className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-display font-bold tracking-wider uppercase transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    hud.weatherMode !== 'auto'
                      ? 'bg-[#38bdf8] text-black font-extrabold'
                      : 'bg-zinc-900 text-zinc-200 hover:bg-white hover:text-black'
                  }`}
                >
                  {hud.weatherCondition === 'light_rain' ? (
                    <CloudRain className="w-3.5 h-3.5" />
                  ) : hud.weatherCondition === 'clear' ? (
                    <Sun className="w-3.5 h-3.5" />
                  ) : (
                    <Cloud className="w-3.5 h-3.5" />
                  )}
                  {hud.weatherMode === 'auto'
                    ? 'Wx: Auto'
                    : hud.weatherMode === 'clear'
                      ? 'Clear'
                      : hud.weatherMode === 'partly_cloudy'
                        ? 'Cloudy'
                        : hud.weatherMode === 'overcast'
                          ? 'Overcast'
                          : 'Rain'}
                </button>
              </div>

              {/* Utility Buttons */}
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={onTogglePartnerChat}
                  title="Talk with Maya on Audio Comms (T)"
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-display font-extrabold tracking-wider uppercase transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    partnerChatOpen
                      ? 'bg-white text-black'
                      : 'bg-[#d91c71] text-white hover:bg-white hover:text-black'
                  }`}
                >
                  <Mic className="w-3.5 h-3.5" />
                  MAYA [T]
                </button>
                <button
                  type="button"
                  onClick={onTriggerWanted}
                  title="Escalate Wanted Level (+1 Star)"
                  className="inline-flex items-center gap-1 px-2 py-1 text-xs font-display font-extrabold tracking-wider uppercase bg-[#e13b3b]/25 text-[#ff7373] hover:bg-[#e13b3b] hover:text-white border border-[#e13b3b]/50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Siren className="w-3.5 h-3.5" />
                  +1★
                </button>
                <button
                  type="button"
                  onClick={onCycleRadio}
                  title={`FM Radio: ${hud.radio.freq} ${hud.radio.name} — ${hud.radio.track} (Press N)`}
                  className="inline-flex items-center gap-1 px-2 py-1 text-xs font-display font-extrabold tracking-wider uppercase transition-colors cursor-pointer whitespace-nowrap shrink-0 bg-zinc-900 text-white hover:bg-white hover:text-black"
                  style={
                    hud.radio.id !== 'off'
                      ? { borderBottom: `2px solid ${hud.radio.accentHex}` }
                      : undefined
                  }
                >
                  <Radio className="w-3.5 h-3.5" style={{ color: hud.radio.accentHex }} />
                  {radioShortLabel}
                </button>
                <button
                  type="button"
                  onClick={onCycleCamera}
                  title="Cycle Camera (C)"
                  className="inline-flex items-center gap-1 px-2 py-1 text-xs font-display font-bold tracking-wider uppercase bg-zinc-900 text-zinc-200 hover:bg-white hover:text-black transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Camera className="w-3.5 h-3.5" />
                  {hud.cameraMode === 'chase' ? 'Chase' : hud.cameraMode === 'action' ? 'Close' : 'Cockpit'}
                </button>
                <button
                  type="button"
                  onClick={onToggleInvertPitch}
                  title="Toggle Invert Pitch"
                  className={`px-2 py-1 text-xs font-display font-bold tracking-wider uppercase transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    invertPitch
                      ? 'bg-[#facc15] text-black'
                      : 'bg-zinc-900 text-zinc-300 hover:bg-white hover:text-black'
                  }`}
                >
                  {invertPitch ? 'Inv: On' : 'Inv: Off'}
                </button>
                <button
                  type="button"
                  onClick={onToggleMute}
                  title={muted ? 'Unmute Audio & Voice' : 'Mute Audio & Voice'}
                  aria-label={muted ? 'Unmute Audio & Voice' : 'Mute Audio & Voice'}
                  className="p-1.5 bg-zinc-900 text-zinc-200 hover:bg-white hover:text-black transition-colors cursor-pointer shrink-0"
                >
                  {muted ? <VolumeX className="w-4 h-4 text-zinc-500" /> : <Volume2 className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => setShowControls((v) => !v)}
                  title="Flight Controls"
                  aria-label="Flight Controls"
                  className={`p-1.5 transition-colors cursor-pointer shrink-0 ${
                    showControls ? 'bg-white text-black' : 'bg-zinc-900 text-zinc-200 hover:bg-white hover:text-black'
                  }`}
                >
                  <HelpCircle className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
