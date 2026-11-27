import { useCallback, useEffect, useRef, useState } from 'react';
import { GameHUD } from './components/GameHUD';
import { PartnerDialogue } from './components/PartnerDialogue';
import { TitleScreen } from './components/TitleScreen';
import { AIRCRAFT_MAP } from './game/aircraftDefs';
import { ViceSkiesEngine } from './game/engine';
import {
  MayaLiveClient,
  type MayaLiveState,
  type MayaToolEvent,
} from './game/mayaLive';
import { MayaVoiceController, type MayaVoiceState } from './game/mayaVoice';
import type { AircraftId, HudSnapshot, MissionType, TimeOfDay } from './game/types';

const INITIAL_HUD: HudSnapshot = {
  started: false,
  phase: 'title',
  wasted: false,
  wastedReason: '',
  aircraftId: 'maverick',
  aircraftName: 'Stunt Mallard',
  isStolenPlane: false,
  takeoffProgress: 0,
  partnerBond: 42,
  partnerSubtitle: null,
  cash: 1250,
  score: 0,
  wantedLevel: 0,
  evading: false,
  evadeProgress: 0,
  inRestrictedZone: false,
  health: 95,
  maxHealth: 95,
  boost: 100,
  speedKnots: 146,
  altitudeFt: 268,
  headingDeg: 24,
  pitchDeg: 0,
  rollDeg: 0,
  missileReady: true,
  missileCooldownRatio: 1,
  lockedTargetName: null,
  lockedScreenPos: null,
  cameraMode: 'chase',
  timeOfDay: 'sunset',
  weatherMode: 'auto',
  weatherCondition: 'partly_cloudy',
  weatherLabel: 'Partly Cloudy',
  cloudDensity: 0.42,
  rainIntensity: 0,
  visibilityMeters: 1650,
  radio: {
    id: 'vice_wave',
    freq: '84.5 FM',
    name: 'VICE RAVE',
    track: 'Skyline Drop (Festival EDM)',
    genre: 'Big Room EDM',
    accentHex: '#ff2e84',
    switchSeq: 0,
  },
  mission: {
    instanceId: 0,
    type: 'freeroam',
    label: 'Free Roam',
    objectiveText: 'Explore Solara Bay · Press M to launch a mission',
    progress: 0,
    total: 0,
    timeRemaining: null,
    distanceToTarget: null,
  },
  missionResult: null,
  banner: null,
  playerX: -315,
  playerZ: 335,
  playerHeading: 0.42,
  blips: [],
  pursuerCount: 0,
  stuntsCompleted: 0,
  pursuersDestroyed: 0,
};

const INITIAL_VOICE_STATE: MayaVoiceState = {
  status: 'idle',
  level: 0,
  error: null,
};

const INITIAL_LIVE_STATE: MayaLiveState = {
  connection: 'disconnected',
  micActive: false,
  micPermissionError: null,
  mayaSpeaking: false,
  mayaLevel: 0,
  userLevel: 0,
  liveCaption: '',
  error: null,
};

const HEIST_PRESETS: Record<
  AircraftId,
  { stolen: boolean; heatStars: number; heistCash: number; autoMission?: MissionType; takeoffLine: string }
> = {
  hydra: {
    stolen: true,
    heatStars: 2,
    heistCash: 1000,
    takeoffLine: "Sirens are screaming! Bury the throttle and rip us off this strip before the choppers pin us down!",
  },
  hauler: {
    stolen: true,
    heatStars: 1,
    heistCash: 600,
    autoMission: 'smuggler_drop',
    takeoffLine: "Ignition's jumped! Slam it down Runway 27—we're jacking the cartel's drop at the Port!",
  },
  maverick: {
    stolen: true,
    heatStars: 0,
    heistCash: 250,
    takeoffLine: "Canopy's locked, radio's cranked! Floor it down Runway 27 and don't fly like a tourist!",
  },
  dodo: {
    stolen: false,
    heatStars: 0,
    heistCash: 0,
    takeoffLine: "Playing it quiet tonight, huh? Alright, crank it down Runway 27 and prove me wrong.",
  },
};

function parseAircraftId(raw: unknown): AircraftId {
  if (raw === 'hydra' || raw === 'hauler' || raw === 'maverick' || raw === 'dodo') {
    return raw;
  }
  const s = String(raw ?? '').toLowerCase();
  if (s.includes('hydra') || s.includes('jet') || s.includes('fighter')) return 'hydra';
  if (s.includes('haul') || s.includes('titan') || s.includes('cargo')) return 'hauler';
  if (s.includes('dodo') || s.includes('cub') || s.includes('bush')) return 'dodo';
  return 'maverick';
}

function parseMissionType(raw: unknown): MissionType | undefined {
  if (raw === 'freeroam' || raw === 'stunt_rings' || raw === 'smuggler_drop' || raw === 'sky_bounty') {
    return raw;
  }
  const s = String(raw ?? '').toLowerCase();
  if (s.includes('stunt') || s.includes('ring')) return 'stunt_rings';
  if (s.includes('drop') || s.includes('smug')) return 'smuggler_drop';
  if (s.includes('bounty') || s.includes('blimp')) return 'sky_bounty';
  return undefined;
}

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<ViceSkiesEngine | null>(null);
  const voiceRef = useRef<MayaVoiceController | null>(null);
  const liveRef = useRef<MayaLiveClient | null>(null);
  const hudRef = useRef<HudSnapshot>(INITIAL_HUD);
  const lastSpokenSubtitleRef = useRef<string | null>(null);
  const takeoffDisconnectTimerRef = useRef<number>(0);

  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [selectedAircraft, setSelectedAircraft] = useState<AircraftId>('maverick');
  const [dockOpen, setDockOpen] = useState(true);
  const [invertPitch, setInvertPitch] = useState(false);
  const [muted, setMuted] = useState(false);
  const [inFlightChatOpen, setInFlightChatOpen] = useState(false);
  const [voiceState, setVoiceState] = useState<MayaVoiceState>(INITIAL_VOICE_STATE);
  const [liveState, setLiveState] = useState<MayaLiveState>(INITIAL_LIVE_STATE);

  hudRef.current = hud;

  const launchPlaneTakeoff = useCallback(
    (aircraftId: AircraftId, overrideMission?: MissionType, keepLiveTail = false) => {
      const engine = engineRef.current;
      if (!engine) return;
      const preset = HEIST_PRESETS[aircraftId];
      setSelectedAircraft(aircraftId);
      setInFlightChatOpen(false);
      engine.addPartnerBond(8);
      engine.stealAndBeginTakeoff({
        aircraftId,
        stolen: preset.stolen,
        heatStars: preset.heatStars,
        heistCash: preset.heistCash,
        autoMission: overrideMission ?? preset.autoMission,
        takeoffLine: preset.takeoffLine,
      });

      window.clearTimeout(takeoffDisconnectTimerRef.current);
      if (keepLiveTail && liveRef.current?.isConnected()) {
        // Stop mic and let Maya finish her excited takeoff reaction live before disconnecting
        liveRef.current.stopMic();
        lastSpokenSubtitleRef.current = preset.takeoffLine;
        takeoffDisconnectTimerRef.current = window.setTimeout(() => {
          liveRef.current?.disconnect();
        }, 4800);
      } else {
        liveRef.current?.disconnect();
      }
    },
    [],
  );

  const handleLiveTool = useCallback(
    (tool: MayaToolEvent) => {
      const engine = engineRef.current;
      if (!engine) return;

      if (tool.name === 'preview_aircraft') {
        const id = parseAircraftId(tool.args.aircraftId);
        setSelectedAircraft(id);
        engine.previewAircraftOnTarmac(id);
      } else if (tool.name === 'steal_and_takeoff') {
        const id = parseAircraftId(tool.args.aircraftId);
        const mission = parseMissionType(tool.args.mission);
        launchPlaneTakeoff(id, mission, true);
      } else if (tool.name === 'jam_wanted') {
        engine.jamWantedWithMaya();
      } else if (tool.name === 'boost_morale') {
        engine.boostMoraleWithMaya();
      } else if (tool.name === 'start_mission') {
        const mission = parseMissionType(tool.args.mission) ?? 'stunt_rings';
        engine.startMission(mission);
      } else if (tool.name === 'return_to_tarmac') {
        setInFlightChatOpen(false);
        engine.enterTarmac(hudRef.current.aircraftId);
      } else if (tool.name === 'add_bond') {
        const delta = Math.max(-5, Math.min(12, Math.round(Number(tool.args.delta) || 6)));
        engine.addPartnerBond(delta);
      }
    },
    [launchPlaneTakeoff],
  );

  // Mount Three.js engine, Ambient TTS VoiceController, and Real-Time Gemini Live Client once
  useEffect(() => {
    const mountEl = canvasMountRef.current;
    if (!mountEl) return;

    const engine = new ViceSkiesEngine(mountEl, (snapshot) => {
      setHud(snapshot);
    });
    engineRef.current = engine;

    const voice = new MayaVoiceController(
      (nextState) => setVoiceState(nextState),
      (speaking, radioFilter) => {
        engine.setSpeechDucking(speaking);
        if (radioFilter) {
          engine.playRadioSquelch(speaking ? 'in' : 'out');
        }
      },
    );
    voiceRef.current = voice;

    const live = new MayaLiveClient(
      (nextLive) => setLiveState(nextLive),
      (tool) => handleLiveTool(tool),
      (speaking, radioMode) => {
        engine.setSpeechDucking(speaking);
        if (radioMode) {
          engine.playRadioSquelch(speaking ? 'in' : 'out');
        }
      },
    );
    liveRef.current = live;

    return () => {
      window.clearTimeout(takeoffDisconnectTimerRef.current);
      live.dispose();
      liveRef.current = null;
      voice.dispose();
      voiceRef.current = null;
      engine.dispose();
      engineRef.current = null;
    };
  }, [handleLiveTool]);

  const openTarmacLiveCall = useCallback((aircraftId: AircraftId) => {
    window.clearTimeout(takeoffDisconnectTimerRef.current);
    voiceRef.current?.stop();
    voiceRef.current?.unlock();
    liveRef.current?.unlockAudio();

    const spec = AIRCRAFT_MAP[aircraftId];
    void liveRef.current?.connect({
      context: {
        phase: 'tarmac',
        aircraftName: spec.name,
        wantedLevel: 0,
        weather: hudRef.current.weatherLabel,
        bond: hudRef.current.partnerBond,
        cash: hudRef.current.cash,
      },
      openingPrompt: `We just cut through the fence onto Solara Strip Runway 27 next to the parked ${spec.name} and three other getaway planes. Greet me with gritty, impatient outlaw swagger in 1 to 2 sharp spoken sentences and ask which bird we're ripping tonight.`,
      radioMode: false,
      autoStartMic: true,
    });
  }, []);

  const openInFlightLiveCall = useCallback(() => {
    window.clearTimeout(takeoffDisconnectTimerRef.current);
    voiceRef.current?.stop();
    voiceRef.current?.unlock();
    liveRef.current?.unlockAudio();
    engineRef.current?.playRadioSquelch('in');

    const cur = hudRef.current;
    void liveRef.current?.connect({
      context: {
        phase: 'flying',
        aircraftName: cur.aircraftName,
        wantedLevel: cur.wantedLevel,
        weather: cur.weatherLabel,
        bond: cur.partnerBond,
        cash: cur.cash,
      },
      openingPrompt: `I just keyed open our cockpit headset while flying the ${cur.aircraftName} (${cur.wantedLevel} wanted stars, ${cur.weatherLabel}). Hit me with a gritty, sharp 1-sentence outlaw check-in and ask what the play is.`,
      radioMode: true,
      autoStartMic: true,
    });
  }, []);

  const closeInFlightLiveCall = useCallback(() => {
    liveRef.current?.disconnect();
    engineRef.current?.playRadioSquelch('out');
    setInFlightChatOpen(false);
  }, []);

  const handleMeetMaya = useCallback(() => {
    setInFlightChatOpen(false);
    engineRef.current?.enterTarmac(selectedAircraft);
    openTarmacLiveCall(selectedAircraft);
  }, [selectedAircraft, openTarmacLiveCall]);

  const handleQuickTakeOff = useCallback(() => {
    voiceRef.current?.unlock();
    liveRef.current?.disconnect();
    setInFlightChatOpen(false);
    engineRef.current?.startGame(selectedAircraft);
  }, [selectedAircraft]);

  const handleToggleInFlightComms = useCallback(() => {
    setInFlightChatOpen((prev) => {
      const next = !prev;
      if (next) {
        openInFlightLiveCall();
      } else {
        liveRef.current?.disconnect();
        engineRef.current?.playRadioSquelch('out');
      }
      return next;
    });
  }, [openInFlightLiveCall]);

  // Global hotkeys for HUD dock (H), Live Voice Call with Maya (T), Escape, and Title Enter
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (!hud.started && e.code === 'Enter') {
        handleMeetMaya();
        return;
      }
      if (e.code === 'KeyH' && hud.started && hud.phase !== 'tarmac') {
        setDockOpen((prev) => !prev);
      } else if (e.code === 'KeyT' && hud.phase === 'flying' && !hud.wasted) {
        handleToggleInFlightComms();
      } else if (e.code === 'Escape' && inFlightChatOpen) {
        closeInFlightLiveCall();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hud.started, hud.phase, hud.wasted, inFlightChatOpen, handleMeetMaya, handleToggleInFlightComms, closeInFlightLiveCall]);

  // Ambient in-flight cockpit radio quips (uses Gemini TTS when Live call is not active)
  useEffect(() => {
    const line = hud.partnerSubtitle;
    if (!line) {
      lastSpokenSubtitleRef.current = null;
      return;
    }
    if (
      !hud.started ||
      hud.phase === 'tarmac' ||
      inFlightChatOpen ||
      muted ||
      hud.wasted ||
      liveRef.current?.isConnected()
    ) {
      return;
    }
    if (lastSpokenSubtitleRef.current === line) return;
    lastSpokenSubtitleRef.current = line;

    const mood =
      hud.wantedLevel >= 2
        ? 'Adrenaline High'
        : hud.weatherCondition === 'light_rain'
          ? 'Watching Rain on Canopy'
          : 'Playful';

    void voiceRef.current?.speak(line, {
      mood,
      radioFilter: true,
    });
  }, [
    hud.partnerSubtitle,
    hud.started,
    hud.phase,
    hud.wasted,
    hud.wantedLevel,
    hud.weatherCondition,
    inFlightChatOpen,
    muted,
  ]);

  const handleTitleSelectAircraft = (id: AircraftId) => {
    setSelectedAircraft(id);
    engineRef.current?.switchAircraft(id, true);
  };

  const handleSelectAircraft = (id: AircraftId) => {
    setSelectedAircraft(id);
    engineRef.current?.switchAircraft(id);
  };

  const handleToggleMute = () => {
    setMuted((prev) => {
      const next = !prev;
      engineRef.current?.setMuted(next);
      voiceRef.current?.setMuted(next);
      liveRef.current?.setMuted(next);
      return next;
    });
  };

  const handleRespawn = () => {
    liveRef.current?.disconnect();
    setInFlightChatOpen(false);
    engineRef.current?.respawn();
  };

  const handleQuickInspect = (aircraftId: AircraftId) => {
    setSelectedAircraft(aircraftId);
    engineRef.current?.previewAircraftOnTarmac(aircraftId);
    const spec = AIRCRAFT_MAP[aircraftId];
    if (liveRef.current?.isConnected()) {
      liveRef.current.sendCue(
        `I just walked over to inspect the ${spec.name} (${spec.role}). Give me a quick 1-sentence pitch on whether we should steal it.`,
      );
    }
  };

  const handleQuickSteal = (aircraftId: AircraftId) => {
    voiceRef.current?.unlock();
    launchPlaneTakeoff(aircraftId, undefined, false);
  };

  const handleQuickInFlightAction = (action: 'jam' | 'stunt' | 'drop' | 'tarmac' | MissionType) => {
    const engine = engineRef.current;
    if (!engine) return;
    if (action === 'jam') {
      engine.jamWantedWithMaya();
      if (liveRef.current?.isConnected()) {
        liveRef.current.sendCue('You just spoofed the LSPD radar and dropped a star off our tail! React in one excited sentence.');
      }
    } else if (action === 'stunt') {
      engine.startMission('stunt_rings');
      closeInFlightLiveCall();
    } else if (action === 'drop') {
      engine.startMission('smuggler_drop');
      closeInFlightLiveCall();
    } else if (action === 'tarmac') {
      setInFlightChatOpen(false);
      engine.enterTarmac(hud.aircraftId);
      openTarmacLiveCall(hud.aircraftId);
    }
  };

  // Unified speaking state for HUD live equalizer
  const effectiveVoiceState: MayaVoiceState = liveState.mayaSpeaking
    ? { status: 'speaking', level: liveState.mayaLevel, error: liveState.error }
    : voiceState;

  return (
    <main className="relative w-full h-full overflow-hidden bg-black">
      {/* Isolated WebGL Viewport Container */}
      <div ref={canvasMountRef} className="fixed inset-0 w-full h-full z-0" />

      {/* GTA Title & Comic-Panel Launch Screen */}
      {!hud.started && (
        <TitleScreen
          selectedAircraft={selectedAircraft}
          onSelectAircraft={handleTitleSelectAircraft}
          onMeetMaya={handleMeetMaya}
          onQuickTakeOff={handleQuickTakeOff}
        />
      )}

      {/* Tarmac Pre-Flight Live Voice Heist Briefing with Maya */}
      {hud.started && hud.phase === 'tarmac' && (
        <>
          <div className="pointer-events-none fixed top-5 left-5 z-20 bg-black/82 border-l-[3px] border-[#ff5e94] px-3.5 py-2 shadow-[0_6px_18px_rgba(0,0,0,0.65)]">
            <div className="font-gta text-2xl leading-none uppercase text-white tracking-wide">
              SOLARA STRIP — RUNWAY 27
            </div>
            <div className="mt-1 flex items-center gap-2 text-[11px] font-display font-bold tracking-[0.14em] uppercase text-zinc-300">
              <span className="text-[#facc15]">LIVE AUDIO HEIST BRIEFING</span>
              <span aria-hidden="true">·</span>
              <span>{hud.weatherLabel}</span>
            </div>
          </div>

          <PartnerDialogue
            mode="tarmac"
            bond={hud.partnerBond}
            aircraftName={hud.aircraftName}
            selectedAircraft={selectedAircraft}
            wantedLevel={hud.wantedLevel}
            liveState={liveState}
            muted={muted}
            onToggleMic={() => void liveRef.current?.toggleMic()}
            onReconnect={() => openTarmacLiveCall(selectedAircraft)}
            onQuickSteal={handleQuickSteal}
            onQuickInspect={handleQuickInspect}
            onQuickInFlightAction={handleQuickInFlightAction}
          />
        </>
      )}

      {/* Active Takeoff & Flight HUD */}
      {hud.started && hud.phase !== 'tarmac' && (
        <GameHUD
          hud={hud}
          dockOpen={dockOpen}
          onToggleDock={() => setDockOpen((v) => !v)}
          onSelectAircraft={handleSelectAircraft}
          onStartMission={(type) => engineRef.current?.startMission(type)}
          onSetTimeOfDay={(tod: TimeOfDay) => engineRef.current?.setTimeOfDay(tod)}
          onCycleWeather={() => engineRef.current?.cycleWeatherMode()}
          onCycleRadio={() => engineRef.current?.cycleRadioStation()}
          onCycleCamera={() => engineRef.current?.cycleCamera()}
          invertPitch={invertPitch}
          onToggleInvertPitch={() =>
            setInvertPitch((prev) => {
              const next = !prev;
              engineRef.current?.setInvertPitch(next);
              return next;
            })
          }
          muted={muted}
          onToggleMute={handleToggleMute}
          onRespawn={handleRespawn}
          onTriggerWanted={() => engineRef.current?.triggerWantedTest()}
          onTogglePartnerChat={handleToggleInFlightComms}
          partnerChatOpen={inFlightChatOpen}
          onFullThrottleTakeoff={() => engineRef.current?.triggerTakeoffFullThrottle()}
          onDismissMissionResult={() => engineRef.current?.dismissMissionResult()}
          onRetryMission={() => engineRef.current?.retryLastMission()}
          voiceState={effectiveVoiceState}
        />
      )}

      {/* In-Flight Live Audio Cockpit Headset Call with Maya */}
      {hud.started && hud.phase === 'flying' && !hud.wasted && inFlightChatOpen && (
        <PartnerDialogue
          mode="inflight"
          bond={hud.partnerBond}
          aircraftName={hud.aircraftName}
          selectedAircraft={selectedAircraft}
          wantedLevel={hud.wantedLevel}
          liveState={liveState}
          muted={muted}
          onToggleMic={() => void liveRef.current?.toggleMic()}
          onReconnect={openInFlightLiveCall}
          onQuickSteal={handleQuickSteal}
          onQuickInspect={handleQuickInspect}
          onQuickInFlightAction={handleQuickInFlightAction}
          onClose={closeInFlightLiveCall}
        />
      )}
    </main>
  );
}
