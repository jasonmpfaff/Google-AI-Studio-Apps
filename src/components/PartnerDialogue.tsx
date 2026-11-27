import { Captions, Heart, Mic, MicOff, PhoneOff, Radio, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { MAYA_PORTRAIT_URL } from '../game/dialogue';
import type { MayaLiveState } from '../game/mayaLive';
import type { AircraftId, MissionType } from '../game/types';

export interface QuickVoiceAction {
  id: string;
  hotkey: string;
  label: string;
  tag: string;
  highlight?: boolean;
  onTrigger: () => void;
}

interface PartnerDialogueProps {
  mode: 'tarmac' | 'inflight';
  bond: number;
  aircraftName: string;
  selectedAircraft: AircraftId;
  wantedLevel: number;
  liveState: MayaLiveState;
  muted: boolean;
  onToggleMic: () => void;
  onReconnect: () => void;
  onQuickSteal: (aircraftId: AircraftId) => void;
  onQuickInspect: (aircraftId: AircraftId) => void;
  onQuickInFlightAction: (action: 'jam' | 'stunt' | 'drop' | 'tarmac' | MissionType) => void;
  onClose?: () => void;
}

const WAVE_WEIGHTS = [0.42, 0.72, 0.95, 0.68, 1.0, 0.84, 0.62, 0.92, 0.76, 0.55, 0.88, 0.48];

export function PartnerDialogue({
  mode,
  bond,
  aircraftName,
  selectedAircraft,
  wantedLevel,
  liveState,
  muted,
  onToggleMic,
  onReconnect,
  onQuickSteal,
  onQuickInspect,
  onQuickInFlightAction,
  onClose,
}: PartnerDialogueProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const [showCaptions, setShowCaptions] = useState(true);

  const isTarmac = mode === 'tarmac';

  const quickActions: QuickVoiceAction[] = isTarmac
    ? [
        {
          id: 'steal_hydra',
          hotkey: '1',
          label: 'STEAL HYDRA-X JET & TAKE OFF',
          tag: '2★ HEIST · +$1,000',
          highlight: selectedAircraft === 'hydra',
          onTrigger: () => onQuickSteal('hydra'),
        },
        {
          id: 'steal_hauler',
          hotkey: '2',
          label: 'BOOST TITAN HAULER & AIR-DROP',
          tag: '1★ · SMUGGLER',
          highlight: selectedAircraft === 'hauler',
          onTrigger: () => onQuickSteal('hauler'),
        },
        {
          id: 'steal_mallard',
          hotkey: '3',
          label: 'SWIPE STUNT MALLARD & TAKE OFF',
          tag: 'CLEAN · STUNTS',
          highlight: selectedAircraft === 'maverick',
          onTrigger: () => onQuickSteal('maverick'),
        },
        {
          id: 'take_dodo',
          hotkey: '4',
          label: 'TAKE DODO CUB FOR SUNSET RUN',
          tag: '0★ · CHILL',
          highlight: selectedAircraft === 'dodo',
          onTrigger: () => onQuickSteal('dodo'),
        },
      ]
    : [
        ...(wantedLevel > 0
          ? [
              {
                id: 'jam_cops',
                hotkey: '1',
                label: 'SPOOF POLICE RADAR',
                tag: '-1★ HEAT',
                highlight: true,
                onTrigger: () => onQuickInFlightAction('jam'),
              },
            ]
          : []),
        {
          id: 'stunts',
          hotkey: wantedLevel > 0 ? '2' : '1',
          label: 'LAUNCH STUNT RING CIRCUIT',
          tag: 'MISSION',
          onTrigger: () => onQuickInFlightAction('stunt'),
        },
        {
          id: 'drop',
          hotkey: wantedLevel > 0 ? '3' : '2',
          label: 'START SMUGGLER AIR-DROP',
          tag: 'BIG CASH',
          onTrigger: () => onQuickInFlightAction('drop'),
        },
        {
          id: 'tarmac',
          hotkey: wantedLevel > 0 ? '4' : '3',
          label: 'LAND AT SOLARA STRIP & STEAL NEW PLANE',
          tag: 'TARMAC',
          onTrigger: () => onQuickInFlightAction('tarmac'),
        },
      ];

  // Number hotkeys 1-4 trigger quick GTA heist/radio actions
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const num = Number(e.key);
      if (num >= 1 && num <= quickActions.length) {
        const act = quickActions[num - 1];
        if (act) {
          e.preventDefault();
          act.onTrigger();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [quickActions]);

  const activeLevel = liveState.mayaSpeaking
    ? Math.max(0.18, liveState.mayaLevel)
    : liveState.micActive
      ? liveState.userLevel
      : 0;

  const statusText = muted
    ? 'AUDIO MUTED — UNMUTE IN HUD'
    : liveState.connection === 'connecting'
      ? 'CONNECTING LIVE VOICE...'
      : liveState.connection === 'error'
        ? 'VOICE CHANNEL OFFLINE'
        : liveState.mayaSpeaking
          ? 'MAYA SPEAKING LIVE'
          : liveState.micActive
            ? 'LIVE CALL — JUST TALK TO MAYA'
            : 'LIVE AUDIO READY — TAP MIC TO TALK';

  return (
    <>
      {/* Optional Clean Rockstar Lower-Third Caption (No Text Chat Wall!) */}
      {showCaptions && liveState.liveCaption && (
        <div
          className={`pointer-events-none fixed left-1/2 -translate-x-1/2 z-30 max-w-2xl px-6 text-center ${
            isTarmac ? 'top-20' : 'bottom-[84px]'
          }`}
        >
          <p className="text-base sm:text-lg font-semibold text-white leading-snug gta-subtitle">
            <span className="text-[#facc15] font-bold mr-1.5">Maya:</span>
            {liveState.liveCaption}
          </p>
        </div>
      )}

      {/* Audio-First GTA Voice Call / Cockpit Comms Panel */}
      <div
        className={`pointer-events-auto fixed z-30 ${
          isTarmac
            ? 'bottom-5 left-1/2 -translate-x-1/2 w-[min(640px,95vw)]'
            : 'top-20 left-5 w-[min(390px,92vw)]'
        }`}
      >
        <div className="gta-panel-frame bg-black/92 overflow-hidden">
          {/* GTA Vice Gradient Call Header */}
          <div className="bg-gradient-to-r from-[#d91c71] via-[#f97316] to-[#facc15] px-4 py-2 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="font-gta text-2xl sm:text-3xl leading-none uppercase text-white gta-text-shadow truncate">
                MAYA VEGA
              </div>
              <div className="mt-0.5 text-[11px] font-display font-extrabold tracking-[0.16em] uppercase text-black/85">
                {isTarmac ? `LIVE VOICE · SOLARA STRIP · ${aircraftName}` : 'LIVE COCKPIT HEADSET · CH 09'}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <div className="bg-black/85 px-2.5 py-1 flex items-center gap-1.5 text-xs font-mono-tabular text-white">
                <Heart className="w-3.5 h-3.5 fill-[#ff5e94] text-[#ff5e94]" />
                <span>{bond}%</span>
              </div>
              {onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  title="End cockpit call (Esc)"
                  aria-label="End cockpit call"
                  className="bg-black/85 hover:bg-[#e13b3b] text-white p-1.5 transition-colors cursor-pointer"
                >
                  <PhoneOff className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {/* Centerpiece Live Audio Visualizer & Voice Controls */}
          <div className="p-3.5 bg-[#090b10] flex items-center gap-4">
            {/* Maya Portrait */}
            <div className="relative shrink-0 w-20 h-20 border-2 border-black bg-zinc-900 overflow-hidden">
              {!imgFailed ? (
                <img
                  src={MAYA_PORTRAIT_URL}
                  alt="Maya Vega"
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="w-full h-full object-cover object-top"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#d91c71] to-[#f59e0b] font-gta text-2xl text-white">
                  MV
                </div>
              )}
            </div>

            {/* Live Reactive Audio Waveform & Mic Controls */}
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-display text-xs font-extrabold tracking-[0.14em] uppercase text-[#facc15]">
                  <Radio className="w-3.5 h-3.5" />
                  {statusText}
                </span>

                <button
                  type="button"
                  onClick={() => setShowCaptions((v) => !v)}
                  title={showCaptions ? 'Hide GTA Subtitles' : 'Show GTA Subtitles'}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-display font-bold tracking-wider uppercase border transition-colors cursor-pointer ${
                    showCaptions
                      ? 'bg-white text-black border-white'
                      : 'bg-zinc-900 text-zinc-400 border-white/15 hover:text-white'
                  }`}
                >
                  <Captions className="w-3 h-3" />
                  CC
                </button>
              </div>

              {/* 12-Bar Live Voice Waveform (Gold = Maya Voice, Cyan = Your Mic) */}
              <div className="mt-2 h-9 bg-black border border-white/10 px-2.5 flex items-center justify-between gap-1">
                {WAVE_WEIGHTS.map((w, idx) => {
                  const barHeight = Math.max(
                    12,
                    Math.min(100, Math.round(activeLevel * w * 100)),
                  );
                  const barColor = liveState.mayaSpeaking
                    ? idx % 2 === 0
                      ? 'bg-[#facc15]'
                      : 'bg-[#ff5e94]'
                    : liveState.micActive && liveState.userLevel > 0.04
                      ? 'bg-[#38bdf8]'
                      : 'bg-zinc-700';
                  return (
                    <div
                      key={idx}
                      className={`flex-1 transition-[height] duration-75 ${barColor}`}
                      style={{ height: `${barHeight}%` }}
                    />
                  );
                })}
              </div>

              {/* Primary Voice Controls */}
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onToggleMic}
                  disabled={liveState.connection !== 'live'}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 font-display text-xs font-extrabold tracking-[0.12em] uppercase transition-colors cursor-pointer disabled:opacity-45 ${
                    liveState.micActive
                      ? 'bg-[#57a65a] hover:bg-white text-black'
                      : 'bg-[#facc15] hover:bg-white text-black'
                  }`}
                >
                  {liveState.micActive ? (
                    <>
                      <Mic className="w-3.5 h-3.5" />
                      MIC LIVE — SPEAK NOW
                    </>
                  ) : (
                    <>
                      <MicOff className="w-3.5 h-3.5" />
                      UNMUTE MIC TO TALK
                    </>
                  )}
                </button>

                {liveState.connection === 'error' && (
                  <button
                    type="button"
                    onClick={onReconnect}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-[#facc15] text-black font-display text-xs font-extrabold tracking-wider uppercase cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    RECONNECT AUDIO
                  </button>
                )}

                {isTarmac && (
                  <span className="text-[11px] text-zinc-400">
                    Ask Maya about the planes or tell her which one to steal
                  </span>
                )}
              </div>

              {(liveState.error || liveState.micPermissionError) && (
                <div className="mt-1.5 text-[11px] text-rose-300 leading-tight">
                  {liveState.error ?? liveState.micPermissionError}
                </div>
              )}
            </div>
          </div>

          {/* Tarmac Aircraft Preview Tabs (lets you inspect planes while talking) */}
          {isTarmac && (
            <div className="grid grid-cols-4 border-t border-white/15 bg-black divide-x divide-white/10">
              {(
                [
                  { id: 'hydra', label: 'HYDRA-X' },
                  { id: 'hauler', label: 'HAULER' },
                  { id: 'maverick', label: 'MALLARD' },
                  { id: 'dodo', label: 'DODO CUB' },
                ] as Array<{ id: AircraftId; label: string }>
              ).map((p) => {
                const active = selectedAircraft === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onQuickInspect(p.id)}
                    className={`py-1.5 font-display text-xs font-extrabold tracking-wider uppercase transition-colors cursor-pointer ${
                      active
                        ? 'bg-white text-black'
                        : 'bg-zinc-950 text-zinc-300 hover:bg-zinc-800 hover:text-white'
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          )}

          {/* Compact GTA Quick-Action Triggers (works alongside voice or if user has no mic) */}
          <div className="border-t border-white/20 divide-y divide-white/10">
            {quickActions.map((act) => (
              <button
                key={act.id}
                type="button"
                onClick={act.onTrigger}
                className={`w-full flex items-center justify-between gap-3 text-left px-4 py-2 text-xs font-display font-extrabold tracking-wider uppercase cursor-pointer group ${
                  act.highlight ? 'gta-menu-row-highlight' : 'gta-menu-row'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`font-mono-tabular text-[11px] font-bold px-1.5 py-[1px] shrink-0 ${
                      act.highlight
                        ? 'bg-black text-[#facc15]'
                        : 'bg-white/15 text-[#facc15] group-hover:bg-black group-hover:text-white'
                    }`}
                  >
                    {act.hotkey}
                  </span>
                  <span className="truncate">{act.label}</span>
                </span>
                <span
                  className={`font-mono-tabular text-[10px] shrink-0 whitespace-nowrap ${
                    act.highlight ? 'text-black/80' : 'text-zinc-400 group-hover:text-black/80'
                  }`}
                >
                  {act.tag}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
