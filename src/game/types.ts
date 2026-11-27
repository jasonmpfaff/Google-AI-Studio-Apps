import type { RadioStationId } from './radio';

export type AircraftId = 'dodo' | 'maverick' | 'hydra' | 'hauler';

export type TimeOfDay = 'sunset' | 'noon' | 'night';

export type WeatherCondition = 'clear' | 'partly_cloudy' | 'overcast' | 'light_rain';

export type WeatherMode = 'auto' | WeatherCondition;

export type FlightPhase = 'title' | 'tarmac' | 'takeoff' | 'flying';

export type CameraMode = 'chase' | 'action' | 'cockpit';

export type MissionType = 'freeroam' | 'stunt_rings' | 'smuggler_drop' | 'sky_bounty';

export interface RadioHudState {
  id: RadioStationId;
  freq: string;
  name: string;
  track: string;
  genre: string;
  accentHex: string;
  switchSeq: number;
}

export interface AircraftSpec {
  id: AircraftId;
  hotkey: string;
  name: string;
  role: string;
  baseSpeed: number;
  maxSpeed: number;
  minSpeed: number;
  boostSpeed: number;
  pitchRate: number;
  rollRate: number;
  yawRate: number;
  maxHealth: number;
  cannonCooldown: number;
  cannonDamage: number;
  missileCooldown: number;
  hasMissiles: boolean;
  deliveryBonusMultiplier: number;
  engineType: 'prop' | 'jet' | 'heavy_prop';
  primaryColor: number;
  accentColor: number;
  trimColor: number;
  summary: string;
}

export interface BannerEvent {
  id: number;
  title: string;
  subtitle?: string;
  tone: 'gold' | 'green' | 'red' | 'cyan';
  expiresAt: number;
}

export interface RadarBlip {
  x: number;
  z: number;
  heading?: number;
  kind: 'police_chopper' | 'police_jet' | 'objective' | 'bounty' | 'spray' | 'ring';
}

export interface MissionHudState {
  instanceId: number;
  type: MissionType;
  label: string;
  objectiveText: string;
  progress: number;
  total: number;
  timeRemaining: number | null;
  distanceToTarget: number | null;
}

export interface MissionResultOverlay {
  id: number;
  outcome: 'passed' | 'failed';
  missionType: MissionType;
  missionLabel: string;
  reason: string;
  cashEarned: number;
  rpGained: number;
  bonusNote?: string;
  progressText: string;
  timeRemaining: number | null;
}

export interface HudSnapshot {
  started: boolean;
  phase: FlightPhase;
  wasted: boolean;
  wastedReason: string;
  aircraftId: AircraftId;
  aircraftName: string;
  isStolenPlane: boolean;
  takeoffProgress: number; // 0..1 on runway roll
  partnerBond: number; // 0..100
  partnerSubtitle: string | null;
  cash: number;
  score: number;
  wantedLevel: number;
  evading: boolean;
  evadeProgress: number; // 0..1
  inRestrictedZone: boolean;
  health: number;
  maxHealth: number;
  boost: number; // 0..100
  speedKnots: number;
  altitudeFt: number;
  headingDeg: number;
  pitchDeg: number;
  rollDeg: number;
  missileReady: boolean;
  missileCooldownRatio: number; // 0..1
  lockedTargetName: string | null;
  lockedScreenPos: { x: number; y: number } | null;
  cameraMode: CameraMode;
  timeOfDay: TimeOfDay;
  weatherMode: WeatherMode;
  weatherCondition: WeatherCondition;
  weatherLabel: string;
  cloudDensity: number; // 0..1
  rainIntensity: number; // 0..1
  visibilityMeters: number;
  radio: RadioHudState;
  mission: MissionHudState;
  missionResult: MissionResultOverlay | null;
  banner: BannerEvent | null;
  playerX: number;
  playerZ: number;
  playerHeading: number;
  blips: RadarBlip[];
  pursuerCount: number;
  stuntsCompleted: number;
  pursuersDestroyed: number;
}

export interface WorldObstacle {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  label: string;
  isDowntown?: boolean;
}
