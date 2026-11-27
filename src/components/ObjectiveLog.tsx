import { Check, ChevronRight, Clock, Crosshair, DollarSign, ListChecks, MapPin } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { AircraftId, MissionHudState, MissionType, RadarBlip } from '../game/types';
import { RESTRICTED_ZONE } from '../game/world';

interface ObjectiveLogProps {
  mission: MissionHudState;
  aircraftId: AircraftId;
  wasted: boolean;
  phase: string;
  playerX: number;
  playerZ: number;
  playerHeading: number;
  blips: RadarBlip[];
}

interface ObjectiveStep {
  id: string;
  label: string;
  detail?: string;
  done: boolean;
  active: boolean;
}

interface MissionBrief {
  code: string;
  title: string;
  contractor: string;
  payoutLabel: string;
  accentHex: string;
  accentTextClass: string;
  accentBgClass: string;
  accentBorderClass: string;
}

const MAP_W = 296;
const MAP_H = 120;
const WORLD_MIN_X = -540;
const WORLD_MAX_X = 630;
const WORLD_MIN_Z = -480;
const WORLD_MAX_Z = 560;

function projectX(wx: number): number {
  const t = (wx - WORLD_MIN_X) / (WORLD_MAX_X - WORLD_MIN_X);
  return Math.max(8, Math.min(MAP_W - 8, t * MAP_W));
}

function projectZ(wz: number): number {
  const t = (wz - WORLD_MIN_Z) / (WORLD_MAX_Z - WORLD_MIN_Z);
  return Math.max(8, Math.min(MAP_H - 8, t * MAP_H));
}

const SCALE_X = MAP_W / (WORLD_MAX_X - WORLD_MIN_X);
const SCALE_Z = MAP_H / (WORLD_MAX_Z - WORLD_MIN_Z);

const SOLARA_ISLANDS = [
  { id: 'downtown', x: 95, z: -20, rx: 185, rz: 190, fill: '#3f4b52' },
  { id: 'downtown_core', x: 95, z: -18, rx: 132, rz: 145, fill: '#556168' },
  { id: 'mount', x: 435, z: -35, rx: 135, rz: 155, fill: '#4c554c' },
  { id: 'airport', x: -310, z: 235, rx: 130, rz: 140, fill: '#46514d' },
  { id: 'fort', x: -320, z: -290, rx: 122, rz: 118, fill: '#52474a' },
  { id: 'port', x: 210, z: 385, rx: 140, rz: 110, fill: '#4e555e' },
];

function getSectorLabel(x: number, z: number): string {
  if (Math.hypot(x - -320, z - -290) < 175) return 'FORT SOLARA';
  if (Math.hypot(x - 210, z - 385) < 185) return 'INDUSTRIAL PORT';
  if (Math.hypot(x - 165, z - 232) < 95) return 'BAY BRIDGE';
  if (Math.hypot(x - -310, z - 235) < 175) return 'SOLARA STRIP';
  if (Math.hypot(x - 435, z - -35) < 185) return 'MT. SOLARA';
  if (Math.hypot(x - 95, z - -20) < 200) return 'DOWNTOWN SOLARA';
  return 'SOLARA BAY';
}

function getMissionBrief(type: MissionType, aircraftId: AircraftId): MissionBrief | null {
  if (type === 'stunt_rings') {
    return {
      code: 'CONTRACT 01 // AEROBATICS',
      title: 'STUNT RING CIRCUIT',
      contractor: 'MAYA VEGA',
      payoutLabel: '+$3,000 + $350/GATE',
      accentHex: '#facc15',
      accentTextClass: 'text-[#facc15]',
      accentBgClass: 'bg-[#facc15]',
      accentBorderClass: 'border-[#facc15]',
    };
  }
  if (type === 'smuggler_drop') {
    const haulerBonus = aircraftId === 'hauler';
    return {
      code: 'CONTRACT 02 // CONTRABAND',
      title: 'SMUGGLER AIR-DROP',
      contractor: 'SOLARA PORT SYNDICATE',
      payoutLabel: haulerBonus ? '+$5,000 (2X HAULER)' : '+$2,500',
      accentHex: '#57a65a',
      accentTextClass: 'text-[#57a65a]',
      accentBgClass: 'bg-[#57a65a]',
      accentBorderClass: 'border-[#57a65a]',
    };
  }
  if (type === 'sky_bounty') {
    return {
      code: 'CONTRACT 03 // INTERCEPT',
      title: 'SKY BOUNTY',
      contractor: 'VICE AIRSPACE BOUNTY',
      payoutLabel: '+$2,500 + $1,000/BLIMP',
      accentHex: '#e13b3b',
      accentTextClass: 'text-[#e13b3b]',
      accentBgClass: 'bg-[#e13b3b]',
      accentBorderClass: 'border-[#e13b3b]',
    };
  }
  return null;
}

function buildSteps(mission: MissionHudState): ObjectiveStep[] {
  if (mission.type === 'stunt_rings') {
    const bridgeDone = mission.progress >= 4;
    const allDone = mission.total > 0 && mission.progress >= mission.total;
    return [
      {
        id: 'rings',
        label: 'Thread Golden Stunt Gates',
        detail: `${mission.progress}/${mission.total}`,
        done: allDone,
        active: !allDone,
      },
      {
        id: 'bridge',
        label: 'Fly Low Under Suspension Bridge (Gate 4)',
        detail: bridgeDone ? 'CLEARED' : 'GATE 4',
        done: bridgeDone,
        active: mission.progress === 3,
      },
      {
        id: 'timer',
        label: 'Finish Circuit Before Timer Runs Out',
        detail: mission.timeRemaining !== null ? `${mission.timeRemaining}s` : undefined,
        done: allDone,
        active: false,
      },
    ];
  }

  if (mission.type === 'smuggler_drop') {
    const pickedUp = mission.progress >= 1;
    const delivered = mission.progress >= 2;
    return [
      {
        id: 'pickup',
        label: 'Collect Green Cargo Beacon at Industrial Port',
        detail: pickedUp ? 'SECURED' : mission.distanceToTarget !== null ? `${mission.distanceToTarget}m` : undefined,
        done: pickedUp,
        active: !pickedUp,
      },
      {
        id: 'deliver',
        label: 'Deliver Contraband to Solara Spire Helipad',
        detail: pickedUp && !delivered && mission.distanceToTarget !== null ? `${mission.distanceToTarget}m` : 'DOWNTOWN',
        done: delivered,
        active: pickedUp && !delivered,
      },
      {
        id: 'evade',
        label: 'Survive LSPD Air Intercept on Approach',
        detail: pickedUp ? '2★ HEAT' : 'STANDBY',
        done: delivered,
        active: pickedUp && !delivered,
      },
    ];
  }

  if (mission.type === 'sky_bounty') {
    const allDown = mission.total > 0 && mission.progress >= mission.total;
    return [
      {
        id: 'blimps',
        label: 'Destroy Smuggler Cargo Blimps',
        detail: `${mission.progress}/${mission.total}`,
        done: allDown,
        active: !allDown,
      },
      {
        id: 'ordnance',
        label: 'Use Homing Missiles [F] or Cannons [SPACE]',
        detail: mission.distanceToTarget !== null ? `NEAREST ${mission.distanceToTarget}m` : undefined,
        done: allDown,
        active: !allDown,
      },
    ];
  }

  return [];
}

function SolaraBayThumbnail({
  missionType,
  accentHex,
  playerX,
  playerZ,
  playerHeading,
  blips,
}: {
  missionType: MissionType;
  accentHex: string;
  playerX: number;
  playerZ: number;
  playerHeading: number;
  blips: RadarBlip[];
}) {
  const objectiveBlips = blips.filter(
    (b) => b.kind === 'ring' || b.kind === 'objective' || b.kind === 'bounty',
  );
  const primary = objectiveBlips[0] ?? null;

  const px = projectX(playerX);
  const pz = projectZ(playerZ);
  // playerHeading = 0 faces North (-Z = up in SVG); positive heading rotates counter-clockwise in Three.js
  const playerRotDeg = (-playerHeading * 180) / Math.PI;

  const sectorName = primary ? getSectorLabel(primary.x, primary.z) : 'SOLARA BAY';
  const targetColor =
    missionType === 'smuggler_drop' && primary && getSectorLabel(primary.x, primary.z) === 'DOWNTOWN SOLARA'
      ? '#facc15'
      : accentHex;

  return (
    <div className="relative bg-[#13212d] border-t border-white/15 overflow-hidden select-none">
      <svg
        viewBox={`0 0 ${MAP_W} ${MAP_H}`}
        className="block w-full h-[116px]"
        role="img"
        aria-label={`Solara Bay tactical map highlighting ${sectorName}`}
      >
        {/* Subtle Tactical Coordinate Grid */}
        {[59, 118, 177, 236].map((gx) => (
          <line key={`gx-${gx}`} x1={gx} y1={0} x2={gx} y2={MAP_H} stroke="rgba(255,255,255,0.06)" strokeWidth={1} />
        ))}
        {[30, 60, 90].map((gy) => (
          <line key={`gy-${gy}`} x1={0} y1={gy} x2={MAP_W} y2={gy} stroke="rgba(255,255,255,0.06)" strokeWidth={1} />
        ))}

        {/* Solara Bay Islands */}
        {SOLARA_ISLANDS.map((isl) => (
          <ellipse
            key={isl.id}
            cx={projectX(isl.x)}
            cy={projectZ(isl.z)}
            rx={isl.rx * SCALE_X}
            ry={isl.rz * SCALE_Z}
            fill={isl.fill}
            stroke="#0b131b"
            strokeWidth={1.2}
          />
        ))}

        {/* Airport Runway 27 */}
        <rect
          x={projectX(-315) - 1.8}
          y={projectZ(240) - 10}
          width={3.6}
          height={20}
          fill="#cbd5e1"
        />

        {/* Suspension Bridge */}
        <line
          x1={projectX(165)}
          y1={projectZ(232) - 11}
          x2={projectX(165)}
          y2={projectZ(232) + 11}
          stroke="#f87171"
          strokeWidth={2.2}
        />

        {/* Fort Solara Restricted Airspace Ring */}
        <circle
          cx={projectX(RESTRICTED_ZONE.cx)}
          cy={projectZ(RESTRICTED_ZONE.cz)}
          r={RESTRICTED_ZONE.radius * SCALE_X}
          fill="rgba(225,59,59,0.14)"
          stroke="rgba(225,59,59,0.65)"
          strokeWidth={1}
          strokeDasharray="3 2"
        />

        {/* Tiny Tactical Map Sector Labels */}
        <text x={projectX(95)} y={projectZ(-20) + 2} textAnchor="middle" fill="rgba(255,255,255,0.34)" fontSize="6.5" fontWeight="700" fontFamily="Barlow Condensed, sans-serif">
          DOWNTOWN
        </text>
        <text x={projectX(-310)} y={projectZ(235) + 16} textAnchor="middle" fill="rgba(255,255,255,0.34)" fontSize="6" fontWeight="700" fontFamily="Barlow Condensed, sans-serif">
          STRIP
        </text>
        <text x={projectX(210)} y={projectZ(385) + 3} textAnchor="middle" fill="rgba(255,255,255,0.34)" fontSize="6" fontWeight="700" fontFamily="Barlow Condensed, sans-serif">
          PORT
        </text>
        <text x={projectX(435)} y={projectZ(-35) + 2} textAnchor="middle" fill="rgba(255,255,255,0.34)" fontSize="6" fontWeight="700" fontFamily="Barlow Condensed, sans-serif">
          MT. SOLARA
        </text>

        {/* Dashed GPS Flight Vector Line from Player to Primary Objective */}
        {primary && (
          <line
            x1={px}
            y1={pz}
            x2={projectX(primary.x)}
            y2={projectZ(primary.z)}
            stroke={targetColor}
            strokeWidth={1.4}
            strokeDasharray="3 3"
            opacity={0.85}
          />
        )}

        {/* Objective Markers + Highlighted Target Reticle */}
        {objectiveBlips.map((blip, idx) => {
          const tx = projectX(blip.x);
          const ty = projectZ(blip.z);
          const isPrimary = idx === 0;
          return (
            <g key={`${blip.kind}-${idx}`}>
              {isPrimary && (
                <>
                  {/* Outer Tactical Highlight Ring + Corner Ticks */}
                  <circle
                    cx={tx}
                    cy={ty}
                    r={12}
                    fill={targetColor}
                    fillOpacity={0.18}
                    stroke={targetColor}
                    strokeWidth={1.2}
                    strokeDasharray="4 2"
                  />
                  <line x1={tx - 16} y1={ty} x2={tx - 9} y2={ty} stroke={targetColor} strokeWidth={1.3} />
                  <line x1={tx + 9} y1={ty} x2={tx + 16} y2={ty} stroke={targetColor} strokeWidth={1.3} />
                  <line x1={tx} y1={ty - 16} x2={tx} y2={ty - 9} stroke={targetColor} strokeWidth={1.3} />
                  <line x1={tx} y1={ty + 9} x2={tx} y2={ty + 16} stroke={targetColor} strokeWidth={1.3} />
                </>
              )}
              {blip.kind === 'bounty' ? (
                <rect
                  x={tx - 3.6}
                  y={ty - 3.6}
                  width={7.2}
                  height={7.2}
                  fill={targetColor}
                  stroke="#000000"
                  strokeWidth={1.2}
                />
              ) : (
                <circle
                  cx={tx}
                  cy={ty}
                  r={isPrimary ? 4.4 : 3.5}
                  fill={targetColor}
                  stroke="#000000"
                  strokeWidth={1.3}
                />
              )}
            </g>
          );
        })}

        {/* Player Aircraft Directional Chevron */}
        <g transform={`translate(${px}, ${pz}) rotate(${playerRotDeg})`}>
          <polygon
            points="0,-5.5 4.2,4.2 0,1.8 -4.2,4.2"
            fill="#ffffff"
            stroke="#000000"
            strokeWidth={1.2}
          />
        </g>
      </svg>

      {/* Top-Left Sector Tag + Top-Right North Badge */}
      <div className="pointer-events-none absolute top-1.5 left-2 bg-black/82 px-1.5 py-[1px] border-l-2 text-[9px] font-display font-extrabold tracking-[0.14em] uppercase text-white" style={{ borderColor: targetColor }}>
        TARGET · {sectorName}
      </div>
      <div className="pointer-events-none absolute top-1.5 right-2 bg-black/85 px-1.5 py-[1px] text-[9px] font-mono-tabular font-bold text-zinc-200">
        N
      </div>
    </div>
  );
}

export function ObjectiveLog({
  mission,
  aircraftId,
  wasted,
  phase,
  playerX,
  playerZ,
  playerHeading,
  blips,
}: ObjectiveLogProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [introFlash, setIntroFlash] = useState(false);
  const lastInstanceRef = useRef<number>(0);

  const isActiveMission = mission.type !== 'freeroam' && phase === 'flying' && !wasted;
  const brief = useMemo(
    () => (isActiveMission ? getMissionBrief(mission.type, aircraftId) : null),
    [isActiveMission, mission.type, aircraftId],
  );
  const steps = useMemo(() => (isActiveMission ? buildSteps(mission) : []), [isActiveMission, mission]);

  // Slide open automatically & trigger classic GTA mission-start header flash on every new mission
  useEffect(() => {
    if (!isActiveMission || mission.instanceId === 0) return;
    if (lastInstanceRef.current !== mission.instanceId) {
      lastInstanceRef.current = mission.instanceId;
      setCollapsed(false);
      setIntroFlash(true);
      const timer = window.setTimeout(() => setIntroFlash(false), 3800);
      return () => window.clearTimeout(timer);
    }
  }, [isActiveMission, mission.instanceId]);

  // Keyboard toggle 'O' for Objective Log when in an active mission
  useEffect(() => {
    if (!isActiveMission) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (!e.repeat && e.code === 'KeyO') {
        setCollapsed((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isActiveMission]);

  const pct =
    mission.total > 0 ? Math.max(0, Math.min(100, Math.round((mission.progress / mission.total) * 100))) : 0;
  const urgentTime = mission.timeRemaining !== null && mission.timeRemaining <= 15;

  return (
    <div className="pointer-events-none fixed right-4 sm:right-5 top-[156px] z-20 flex flex-col items-end">
      <AnimatePresence mode="wait">
        {isActiveMission && brief && !collapsed && (
          <motion.aside
            key={`obj-log-${mission.instanceId}`}
            initial={{ x: 340, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 340, opacity: 0 }}
            transition={{ duration: 0.34, ease: [0.16, 1, 0.3, 1] }}
            aria-label="Mission Objective Log"
            className="pointer-events-auto w-[min(324px,86vw)] gta-panel-frame bg-black/90 overflow-hidden"
          >
            {/* Classic GTA Mission Start Top Header Strip */}
            <div
              className={`px-3.5 py-2 flex items-center justify-between gap-2 transition-colors duration-300 ${
                introFlash ? `${brief.accentBgClass} text-black` : 'bg-zinc-950 text-white border-b border-white/15'
              }`}
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <ListChecks
                  className={`w-4 h-4 shrink-0 ${introFlash ? 'text-black' : brief.accentTextClass}`}
                />
                <span className="font-display text-xs font-extrabold tracking-[0.18em] uppercase truncate">
                  {introFlash ? 'NEW MISSION STARTED' : 'OBJECTIVE LOG'}
                </span>
              </div>

              <button
                type="button"
                onClick={() => setCollapsed(true)}
                title="Collapse Objective Log (O)"
                aria-label="Collapse Objective Log"
                className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-mono-tabular font-bold uppercase cursor-pointer transition-colors shrink-0 ${
                  introFlash
                    ? 'bg-black/85 text-white hover:bg-black'
                    : 'bg-white/10 text-zinc-300 hover:bg-white hover:text-black'
                }`}
              >
                <span>[O]</span>
                <ChevronRight className="w-3 h-3" />
              </button>
            </div>

            {/* Mission Title & Contractor Banner */}
            <div className={`px-3.5 py-2 bg-[#090b10] border-r-[4px] ${brief.accentBorderClass}`}>
              <div className="flex items-center justify-between gap-2 text-[10px] font-mono-tabular text-zinc-400 tracking-wider">
                <span>{brief.code}</span>
                <span className="text-zinc-300">{brief.contractor}</span>
              </div>

              <div className={`mt-0.5 font-gta text-2xl leading-none uppercase tracking-wide ${brief.accentTextClass}`}>
                {brief.title}
              </div>

              {/* Live Payout + Distance + Countdown Strip */}
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono-tabular">
                <span className="inline-flex items-center gap-1 text-[#57a65a] font-bold">
                  <DollarSign className="w-3 h-3" />
                  {brief.payoutLabel.replace(/^\+\$/, '')}
                </span>

                {mission.distanceToTarget !== null && (
                  <span className="inline-flex items-center gap-1 text-zinc-200">
                    <MapPin className="w-3 h-3 text-[#facc15]" />
                    {mission.distanceToTarget}m
                  </span>
                )}

                {mission.timeRemaining !== null && (
                  <span
                    className={`inline-flex items-center gap-1 font-bold ${
                      urgentTime ? 'text-[#e13b3b]' : 'text-white'
                    }`}
                  >
                    <Clock className="w-3 h-3" />
                    {mission.timeRemaining}s
                  </span>
                )}
              </div>
            </div>

            {/* Stylized Solara Bay Tactical Minimap Thumbnail Highlighting Objective Location */}
            <SolaraBayThumbnail
              missionType={mission.type}
              accentHex={brief.accentHex}
              playerX={playerX}
              playerZ={playerZ}
              playerHeading={playerHeading}
              blips={blips}
            />

            {/* Structured Step-by-Step GTA Objective Checklist */}
            <div className="border-t border-white/15 divide-y divide-white/10 bg-black/92">
              {steps.map((step) => (
                <div
                  key={step.id}
                  className={`px-3.5 py-1.5 flex items-start justify-between gap-2.5 text-xs ${
                    step.done
                      ? 'text-zinc-500'
                      : step.active
                        ? 'bg-white/[0.06] text-white'
                        : 'text-zinc-300'
                  }`}
                >
                  <div className="flex items-start gap-2 min-w-0">
                    <span
                      className={`mt-[2px] w-4 h-4 shrink-0 flex items-center justify-center border ${
                        step.done
                          ? 'bg-[#57a65a] border-[#57a65a] text-black'
                          : step.active
                            ? `${brief.accentBorderClass} text-white`
                            : 'border-white/25 text-zinc-500'
                      }`}
                    >
                      {step.done ? (
                        <Check className="w-3 h-3 stroke-[3]" />
                      ) : step.active ? (
                        <Crosshair className={`w-2.5 h-2.5 ${brief.accentTextClass}`} />
                      ) : null}
                    </span>

                    <span className={`leading-snug ${step.done ? 'line-through' : 'font-medium'}`}>
                      {step.label}
                    </span>
                  </div>

                  {step.detail && (
                    <span
                      className={`font-mono-tabular text-[10px] font-bold uppercase shrink-0 whitespace-nowrap mt-[2px] ${
                        step.done
                          ? 'text-[#57a65a]'
                          : step.active
                            ? brief.accentTextClass
                            : 'text-zinc-400'
                      }`}
                    >
                      {step.detail}
                    </span>
                  )}
                </div>
              ))}
            </div>

            {/* Flush GTA Progress Bar Footer */}
            <div className="bg-black px-3.5 py-2 border-t border-white/15">
              <div className="flex items-center justify-between text-[10px] font-display font-bold tracking-[0.14em] uppercase text-zinc-400 mb-1">
                <span>MISSION PROGRESS</span>
                <span className="font-mono-tabular text-white">
                  {mission.progress} / {mission.total} ({pct}%)
                </span>
              </div>
              <div className="h-[6px] w-full bg-zinc-800 overflow-hidden">
                <div
                  className={`h-full transition-[width] duration-200 ${brief.accentBgClass}`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          </motion.aside>
        )}

        {/* Compact Edge Re-Open Tab when Collapsed */}
        {isActiveMission && brief && collapsed && (
          <motion.button
            key={`obj-tab-${mission.instanceId}`}
            type="button"
            initial={{ x: 100, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 100, opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={() => setCollapsed(false)}
            className={`pointer-events-auto gta-panel-frame bg-black/90 hover:bg-white hover:text-black text-white px-3 py-2 border-r-[4px] ${brief.accentBorderClass} flex items-center gap-2 cursor-pointer transition-colors`}
          >
            <ListChecks className={`w-4 h-4 ${brief.accentTextClass}`} />
            <div className="text-left">
              <div className="font-display text-xs font-extrabold tracking-[0.14em] uppercase leading-none">
                OBJECTIVES [O]
              </div>
              <div className="mt-0.5 font-mono-tabular text-[10px] text-zinc-400">
                {mission.progress}/{mission.total}
                {mission.timeRemaining !== null ? ` · ${mission.timeRemaining}s` : ''}
              </div>
            </div>
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}
