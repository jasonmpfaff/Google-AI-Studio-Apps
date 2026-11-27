import { useEffect, useRef } from 'react';
import type { RadarBlip } from '../game/types';
import { RESTRICTED_ZONE } from '../game/world';

interface RadarMinimapProps {
  playerX: number;
  playerZ: number;
  playerHeading: number;
  blips: RadarBlip[];
  wantedLevel: number;
  health: number;
  maxHealth: number;
  boost: number;
  partnerBond: number;
  speedKnots: number;
  altitudeFt: number;
}

const ISLAND_SHAPES = [
  // Downtown Solara
  { x: 95, z: -20, rx: 185, rz: 190, fill: '#4b555a' },
  // Downtown Concrete Core
  { x: 95, z: -18, rx: 138, rz: 152, fill: '#646f76' },
  // Mount Solara
  { x: 435, z: -35, rx: 135, rz: 155, fill: '#575e56' },
  // Airport Peninsula
  { x: -310, z: 235, rx: 130, rz: 140, fill: '#525b58' },
  // Fort Solara Military Island
  { x: -320, z: -290, rx: 122, rz: 118, fill: '#5d5355' },
  // Industrial Cargo Port
  { x: 210, z: 385, rx: 140, rz: 110, fill: '#5b6169' },
];

export function RadarMinimap({
  playerX,
  playerZ,
  playerHeading,
  blips,
  wantedLevel,
  health,
  maxHealth,
  boost,
  partnerBond,
  speedKnots,
  altitudeFt,
}: RadarMinimapProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const cx = w * 0.5;
    const cy = h * 0.56;
    const scale = 0.168;

    // Classic GTA V matte tactical satellite water
    ctx.fillStyle = '#1b2b38';
    ctx.fillRect(0, 0, w, h);

    // Subtle tactical grid
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.lineWidth = 1;
    for (let g = 32; g < w; g += 32) {
      ctx.beginPath();
      ctx.moveTo(g, 0);
      ctx.lineTo(g, h);
      ctx.stroke();
    }
    for (let g = 32; g < h; g += 32) {
      ctx.beginPath();
      ctx.moveTo(0, g);
      ctx.lineTo(w, g);
      ctx.stroke();
    }

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(playerHeading);

    const toRadar = (wx: number, wz: number): [number, number] => [
      (wx - playerX) * scale,
      (wz - playerZ) * scale,
    ];

    // Draw islands with crisp GTA map shore outline
    for (const isl of ISLAND_SHAPES) {
      const [rx, rz] = toRadar(isl.x, isl.z);
      ctx.fillStyle = isl.fill;
      ctx.strokeStyle = 'rgba(15, 23, 32, 0.7)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(rx, rz, isl.rx * scale, isl.rz * scale, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Airport Runway 27 strip
    const [rwx, rwz] = toRadar(-315, 240);
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(rwx - 2.5, rwz - 19, 5, 38);

    // Suspension Bridge span
    const [bx, bz] = toRadar(165, 232);
    ctx.strokeStyle = '#f87171';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(bx, bz - 22);
    ctx.lineTo(bx, bz + 22);
    ctx.stroke();

    // Fort Solara Restricted Airspace
    const [fzx, fzz] = toRadar(RESTRICTED_ZONE.cx, RESTRICTED_ZONE.cz);
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.9)';
    ctx.fillStyle = 'rgba(239, 68, 68, 0.18)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(fzx, fzz, RESTRICTED_ZONE.radius * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Draw Blips
    const nowPhase = Math.floor(performance.now() / 220) % 2 === 0;
    for (const blip of blips) {
      let [px, pz] = toRadar(blip.x, blip.z);
      const dist = Math.hypot(px, pz);
      const maxR = Math.min(w, h) * 0.44;
      let clamped = false;
      if (dist > maxR && (blip.kind === 'ring' || blip.kind === 'objective' || blip.kind === 'bounty')) {
        px = (px / dist) * maxR;
        pz = (pz / dist) * maxR;
        clamped = true;
      }

      if (blip.kind === 'police_chopper' || blip.kind === 'police_jet') {
        ctx.fillStyle = nowPhase ? 'rgba(239, 68, 68, 0.28)' : 'rgba(59, 130, 246, 0.28)';
        ctx.beginPath();
        ctx.arc(px, pz, blip.kind === 'police_jet' ? 14 : 11, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = nowPhase ? '#ef4444' : '#3b82f6';
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(px, pz, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (blip.kind === 'spray') {
        ctx.strokeStyle = '#22d3ee';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(px, pz, 4.4, 0, Math.PI * 2);
        ctx.stroke();
      } else if (blip.kind === 'ring' || blip.kind === 'objective') {
        ctx.fillStyle = blip.kind === 'ring' ? '#facc15' : '#57a65a';
        ctx.beginPath();
        ctx.arc(px, pz, clamped ? 4.8 : 5.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      } else if (blip.kind === 'bounty') {
        ctx.fillStyle = '#e13b3b';
        ctx.fillRect(px - 4, pz - 4, 8, 8);
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(px - 4, pz - 4, 8, 8);
      }
    }

    ctx.restore();

    // Wanted red/blue edge tint inside radar (authentic GTA V police radar flash)
    if (wantedLevel > 0) {
      ctx.strokeStyle = nowPhase ? 'rgba(239, 68, 68, 0.85)' : 'rgba(59, 130, 246, 0.85)';
      ctx.lineWidth = 3;
      ctx.strokeRect(1.5, 1.5, w - 3, h - 3);
    }

    // GTA North square indicator on rim
    const nAngle = playerHeading - Math.PI / 2;
    const nx = cx + Math.cos(nAngle) * (w * 0.43);
    const ny = cy + Math.sin(nAngle) * (h * 0.43);
    ctx.fillStyle = '#000000';
    ctx.fillRect(nx - 7, ny - 7, 14, 14);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 10px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', nx, ny + 0.5);

    // Player chevron
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(0, -7.5);
    ctx.lineTo(5.8, 5.8);
    ctx.lineTo(0, 2.6);
    ctx.lineTo(-5.8, 5.8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }, [playerX, playerZ, playerHeading, blips, wantedLevel]);

  const healthPct = Math.max(0, Math.min(100, (health / Math.max(1, maxHealth)) * 100));
  const boostPct = Math.max(0, Math.min(100, boost));
  const bondPct = Math.max(0, Math.min(100, partnerBond));

  return (
    <div className="pointer-events-none select-none w-[224px] bg-black p-[3px] shadow-[0_8px_24px_rgba(0,0,0,0.8)]">
      {/* Sharp GTA V Rectangular Radar Viewport */}
      <div className="relative overflow-hidden bg-[#1b2b38]">
        <canvas ref={canvasRef} width={218} height={134} className="block w-full h-[134px]" />

        {/* Flush Aviation Telemetry Strip inside Radar Bottom Edge */}
        <div className="flex items-center justify-between px-2 py-[3px] bg-black/88 border-t border-white/10 text-[10px] font-mono-tabular text-zinc-200 tracking-wide">
          <span>{speedKnots} KTS</span>
          <span className="text-zinc-500">|</span>
          <span>ALT {altitudeFt} FT</span>
        </div>
      </div>

      {/* Iconic GTA V Flush 3-Bar Strip Directly Beneath Radar: Hull (Green) · Boost (Blue) · Maya Bond (Vice Pink) */}
      <div className="mt-[3px] grid grid-cols-[1.8fr_1fr_1fr] gap-[3px] bg-black">
        <div className="h-[8px] bg-[#1a2e1c] overflow-hidden" title={`Hull ${Math.round(healthPct)}%`}>
          <div
            className={`h-full transition-[width] duration-100 ${
              healthPct < 35 ? 'bg-[#e13b3b]' : 'bg-[#57a65a]'
            }`}
            style={{ width: `${healthPct}%` }}
          />
        </div>
        <div className="h-[8px] bg-[#142636] overflow-hidden" title={`Boost ${Math.round(boostPct)}%`}>
          <div
            className="h-full bg-[#38bdf8] transition-[width] duration-100"
            style={{ width: `${boostPct}%` }}
          />
        </div>
        <div className="h-[8px] bg-[#361627] overflow-hidden" title={`Maya Bond ${Math.round(bondPct)}%`}>
          <div
            className="h-full bg-[#ff5e94] transition-[width] duration-100"
            style={{ width: `${bondPct}%` }}
          />
        </div>
      </div>
    </div>
  );
}
