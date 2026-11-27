import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { AIRCRAFT_MAP } from './aircraftDefs';
import { FlightAudio } from './audio';
import {
  buildCargoBlimp,
  buildInterceptorJet,
  buildPlayerAircraft,
  buildPoliceChopper,
  type AircraftRig,
  type InterceptorJetRig,
  type PoliceChopperRig,
} from './models';
import { MAYA_QUIPS } from './dialogue';
import { GtaRadio } from './radio';
import { createContactShadowTexture } from './textures';
import type {
  AircraftId,
  BannerEvent,
  CameraMode,
  FlightPhase,
  HudSnapshot,
  MissionResultOverlay,
  MissionType,
  RadarBlip,
  TimeOfDay,
  WeatherCondition,
  WeatherMode,
} from './types';
import {
  AIRPORT_SPAWN,
  buildSolaraWorld,
  getTerrainHeight,
  isInRestrictedAirspace,
  type WorldRefs,
} from './world';

// Module-scope reusable math objects (zero GC in animation loop)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _v4 = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _up = new THREE.Vector3();
const _right = new THREE.Vector3();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _quat = new THREE.Quaternion();
const _lookMat = new THREE.Matrix4();
const _skyColorA = new THREE.Color();
const _skyColorB = new THREE.Color();
const _fogColorA = new THREE.Color();
const _fogColorB = new THREE.Color();

// Cinematic GTA V / Vice City split-tone color grade, crisp S-curve contrast, subtle vignette & boost chromatic pull
const GtaGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uHighlightTint: { value: new THREE.Color(1.06, 0.99, 0.92) },
    uShadowTint: { value: new THREE.Color(1.03, 0.95, 1.08) },
    uSaturation: { value: 1.18 },
    uContrast: { value: 1.07 },
    uVignette: { value: 0.26 },
    uChromatic: { value: 0.0 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform vec3 uHighlightTint;
    uniform vec3 uShadowTint;
    uniform float uSaturation;
    uniform float uContrast;
    uniform float uVignette;
    uniform float uChromatic;
    varying vec2 vUv;

    void main() {
      vec2 centered = vUv - 0.5;
      float dist = length(centered);
      vec2 dir = dist > 0.0001 ? centered / dist : vec2(0.0);
      float ca = uChromatic * dist * dist;

      vec3 col;
      col.r = texture2D(tDiffuse, vUv + dir * ca).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv - dir * ca).b;

      // Split-tone Rockstar sunlight highlights vs rich neon/twilight shadows
      float luma = dot(col, vec3(0.299, 0.587, 0.114));
      vec3 gradeTint = mix(uShadowTint, uHighlightTint, smoothstep(0.18, 0.78, luma));
      col *= gradeTint;

      // Punchy filmic saturation & crisp contrast curve
      float gradedLuma = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(vec3(gradedLuma), col, uSaturation);
      col = (col - 0.5) * uContrast + 0.5;

      // Subtle cinema edge framing vignette
      float vig = 1.0 - smoothstep(0.46, 0.95, dist) * uVignette;
      col = clamp(col * vig, 0.0, 1.0);

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

interface WeatherProfile {
  label: string;
  cloudDensity: number;
  rainIntensity: number;
  fogMultiplier: number;
  sunDim: number;
  visibilityMeters: number;
}

const WEATHER_PROFILES: Record<WeatherCondition, WeatherProfile> = {
  clear: {
    label: 'Clear Skies',
    cloudDensity: 0.16,
    rainIntensity: 0.0,
    fogMultiplier: 1.0,
    sunDim: 1.0,
    visibilityMeters: 2400,
  },
  partly_cloudy: {
    label: 'Partly Cloudy',
    cloudDensity: 0.52,
    rainIntensity: 0.0,
    fogMultiplier: 1.38,
    sunDim: 0.86,
    visibilityMeters: 1650,
  },
  overcast: {
    label: 'Overcast',
    cloudDensity: 0.86,
    rainIntensity: 0.0,
    fogMultiplier: 1.92,
    sunDim: 0.62,
    visibilityMeters: 980,
  },
  light_rain: {
    label: 'Light Rain',
    cloudDensity: 0.96,
    rainIntensity: 0.88,
    fogMultiplier: 2.38,
    sunDim: 0.5,
    visibilityMeters: 680,
  },
};

const AUTO_WEATHER_SEQUENCE: WeatherCondition[] = [
  'partly_cloudy',
  'overcast',
  'light_rain',
  'partly_cloudy',
  'clear',
];

interface Projectile {
  mesh: THREE.Mesh;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  fromPlayer: boolean;
  isMissile: boolean;
  damage: number;
  life: number;
  target: TargetableEntity | null;
}

interface Particle {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  age: number;
  maxAge: number;
  startScale: number;
  endScale: number;
}

interface TargetableEntity {
  id: number;
  name: string;
  position: THREE.Vector3;
  radius: number;
  health: number;
  alive: boolean;
}

interface Pursuer extends TargetableEntity {
  kind: 'chopper' | 'jet';
  heading: number;
  pitch: number;
  speed: number;
  fireCooldown: number;
  orbitSign: number;
  chopperRig?: PoliceChopperRig;
  jetRig?: InterceptorJetRig;
  root: THREE.Group;
}

interface BountyBlimp extends TargetableEntity {
  root: THREE.Group;
  orbitCenter: THREE.Vector3;
  orbitRadius: number;
  orbitAngle: number;
  orbitSpeed: number;
  altitude: number;
}

interface StuntRing {
  position: THREE.Vector3;
  rotationY: number;
  radius: number;
  mesh: THREE.Group;
  cleared: boolean;
}

export class ViceSkiesEngine {
  private container: HTMLElement;
  private onHudUpdate: (snapshot: HudSnapshot) => void;
  private renderer: THREE.WebGLRenderer;
  private isSoftwareGl: boolean;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private gradePass: ShaderPass | null = null;
  private chromaticAmt = 0;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private world: WorldRefs;
  private audio = new FlightAudio();
  private radio = new GtaRadio();
  private radioSwitchSeq = 0;

  // Lighting refs
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private rimLight: THREE.DirectionalLight;
  private fog: THREE.FogExp2;

  // Player & Phase state
  private started = false;
  private phase: FlightPhase = 'title';
  private wasted = false;
  private wastedReason = '';
  private aircraftId: AircraftId = 'maverick';
  private isStolenPlane = false;
  private pendingAutoMission: MissionType | null = null;
  private takeoffProgress = 0;
  private takeoffThrottleLatch = false;
  private partnerBond = 42;
  private partnerSubtitle: string | null = null;
  private partnerSubtitleUntil = 0;
  private tarmacCamAngle = 0.65;
  private playerRig: AircraftRig;
  private playerPos = new THREE.Vector3(AIRPORT_SPAWN.x, AIRPORT_SPAWN.y, AIRPORT_SPAWN.z);
  private playerHeading = AIRPORT_SPAWN.heading;
  private playerPitch = 0.04;
  private playerRoll = 0;
  private playerSpeed = 68;
  private playerHealth = 95;
  private playerBoost = 100;
  private invulnerableTimer = 0;
  private contactShadow: THREE.Mesh;

  // Camera & Atmosphere state
  private cameraMode: CameraMode = 'chase';
  private timeOfDay: TimeOfDay = 'sunset';
  private invertPitch = false;
  private camPos = new THREE.Vector3(-340, 48, 385);
  private camLook = new THREE.Vector3(-315, 28, 335);
  private shakeIntensity = 0;
  private titleOrbitAngle = 0.4;

  // Dynamic Weather state
  private weatherMode: WeatherMode = 'auto';
  private weatherCondition: WeatherCondition = 'partly_cloudy';
  private autoWeatherIndex = 0;
  private weatherChangeTimer = 34;
  private cloudDensity = 0.42;
  private rainIntensity = 0.0;
  private fogMultiplier = 1.25;
  private sunDim = 0.9;
  private baseSkyHex = 0xf4b28c;
  private baseFogHex = 0xf4b28c;
  private baseFogDensity = 0.00072;
  private baseSunIntensity = 2.4;
  private baseHemiIntensity = 0.88;
  private baseRimIntensity = 0.7;

  // 3D Rain Streak System (single draw call, zero-GC)
  private rainLines!: THREE.LineSegments;
  private rainMat!: THREE.LineBasicMaterial;
  private rainPositions!: Float32Array;
  private rainOffsets!: Float32Array;
  private rainCount = 460;

  // Controls
  private keys = new Set<string>();
  private mouseLeftDown = false;
  private cannonTimer = 0;
  private missileTimer = 0;

  // Progression & Wanted System
  private cash = 1250;
  private score = 0;
  private wantedLevel = 0;
  private evading = false;
  private evadeTimer = 0;
  private restrictedCooldown = 0;
  private recklessTimer = 0;
  private stuntsCompleted = 0;
  private pursuersDestroyed = 0;

  // Free-roam stunt cooldowns
  private bridgeStuntCooldown = 0;
  private knifeFlightAccum = 0;
  private knifeStuntCooldown = 0;
  private waveSkimAccum = 0;
  private waveStuntCooldown = 0;
  private towerBuzzCooldown = 0;

  // Entities
  private nextEntityId = 1;
  private pursuers: Pursuer[] = [];
  private projectiles: Projectile[] = [];
  private particles: Particle[] = [];
  private trailTimer = 0;

  // Mission state
  private missionInstanceId = 0;
  private missionResultId = 0;
  private missionType: MissionType = 'freeroam';
  private stuntRings: StuntRing[] = [];
  private currentRingIndex = 0;
  private missionTimeLeft: number | null = null;
  private dropPhase: 'pickup' | 'deliver' = 'pickup';
  private dropBeacon: THREE.Group | null = null;
  private dropTargetPos = new THREE.Vector3();
  private bountyBlimps: BountyBlimp[] = [];
  private missionProgress = 0;
  private missionTotal = 0;
  private missionCashEarned = 0;
  private missionRpEarned = 0;
  private missionResult: MissionResultOverlay | null = null;

  // Banner state
  private bannerId = 1;
  private activeBanner: BannerEvent | null = null;

  // Shared projectile/particle geometries & materials
  private playerBoltGeo = new THREE.BoxGeometry(0.28, 0.28, 3.8);
  private playerBoltMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
  private enemyBoltGeo = new THREE.BoxGeometry(0.32, 0.32, 3.6);
  private enemyBoltMat = new THREE.MeshBasicMaterial({ color: 0xff4d4f });
  private missileGeo = new THREE.CylinderGeometry(0.18, 0.22, 2.4, 8);
  private missileMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: 0xf97316,
    emissiveIntensity: 1.4,
  });
  private particleGeo = new THREE.IcosahedronGeometry(1, 0);

  // Loop & lifecycle
  private frameId = 0;
  private disposed = false;
  private lastTime = performance.now();
  private elapsed = 0;
  private hudEmitAccum = 0;

  constructor(container: HTMLElement, onHudUpdate: (snapshot: HudSnapshot) => void) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;

    // Detect software WebGL cleanly without touching userAgent
    this.isSoftwareGl = (() => {
      const probe = document.createElement('canvas').getContext('webgl2');
      if (!probe) return true;
      const ext = probe.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
      const gpu = String(probe.getParameter(param));
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);

    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';

    // Scene & Studio Environment Map (RoomEnvironment on every device)
    this.scene = new THREE.Scene();
    this.fog = new THREE.FogExp2(0xf5b895, 0.00078);
    this.scene.fog = this.fog;
    this.scene.background = new THREE.Color(0xf5b895);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Camera
    const aspect = (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(62, aspect, 0.6, 2600);

    // 3-Point Outdoor Lighting Rig (Warm Sun Key + Cool Sky/Ground Hemisphere + Rim Light)
    this.sunLight = new THREE.DirectionalLight(0xffcf96, 2.35);
    this.sunLight.position.set(280, 260, -210);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 20;
    this.sunLight.shadow.camera.far = 900;
    const d = 320;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.02;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.hemiLight = new THREE.HemisphereLight(0x88c8ff, 0x3b495e, 0.85);
    this.scene.add(this.hemiLight);

    this.rimLight = new THREE.DirectionalLight(0xf97316, 0.65);
    this.rimLight.position.set(-240, 120, 220);
    this.scene.add(this.rimLight);

    // Build Solara Bay world
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.world = buildSolaraWorld(maxAniso);
    this.scene.add(this.world.group);

    // Build initial player aircraft
    this.playerRig = buildPlayerAircraft(this.aircraftId);
    this.playerRig.group.position.copy(this.playerPos);
    this.scene.add(this.playerRig.group);

    // Ground contact shadow beneath aircraft (fades out at higher altitude)
    const shadowTex = createContactShadowTexture();
    this.contactShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(14, 14),
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
      }),
    );
    this.contactShadow.rotation.x = -Math.PI / 2;
    this.scene.add(this.contactShadow);

    this.missileGeo.rotateX(Math.PI / 2);

    this.initRainSystem();

    // GPU-accelerated GTA Post-Processing Stack (UnrealBloom + OutputPass + GTA Split-Tone Grade)
    if (!this.isSoftwareGl) {
      const w = container.clientWidth || window.innerWidth;
      const h = Math.max(1, container.clientHeight || window.innerHeight);
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5))),
        0.42,
        0.52,
        0.82,
      );
      this.composer.addPass(this.bloomPass);
      this.composer.addPass(new OutputPass());
      this.gradePass = new ShaderPass(GtaGradeShader);
      this.composer.addPass(this.gradePass);
    }

    this.applyTimeOfDay(this.timeOfDay);
    this.applyAtmosphereVisuals();
    this.bindEvents();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Emit initial snapshot & begin loop
    this.emitHud();
    this.lastTime = performance.now();
    this.tick();
  }

  // -------------------- Public Controls API --------------------

  public startGame(aircraftId?: AircraftId): void {
    this.audio.unlock();
    this.radio.start();
    this.radioSwitchSeq++;
    if (aircraftId && aircraftId !== this.aircraftId) {
      this.switchAircraft(aircraftId, true);
    }
    this.started = true;
    this.phase = 'flying';
    this.wasted = false;
    this.resetPlayerToAirspace();
    this.showBanner('SOLARA BAY AIRSPACE', 'Press T to talk with Maya · N for EDM Radio · M for missions', 'gold', 3.4);
    this.sayPartnerLine("Comms are hot and the bass is cranked. Where are we causing trouble first?", 4.2);
    this.emitHud();
  }

  public enterTarmac(aircraftId?: AircraftId): void {
    this.audio.unlock();
    this.radio.start();
    if (aircraftId && aircraftId !== this.aircraftId) {
      this.switchAircraft(aircraftId, true);
    }
    this.started = true;
    this.phase = 'tarmac';
    this.wasted = false;
    this.wastedReason = '';
    this.clearPursuers();
    this.clearMissionObjects();
    this.missionType = 'freeroam';
    this.missionTimeLeft = null;
    this.missionResult = null;
    this.wantedLevel = 0;
    this.evading = false;
    this.evadeTimer = 0;
    this.takeoffProgress = 0;
    this.takeoffThrottleLatch = false;

    const runwayY = Math.max(5.2, getTerrainHeight(-315, 326)) + 1.55;
    this.playerPos.set(-315, runwayY, 326);
    this.playerHeading = 0; // pointed straight north down Runway 27
    this.playerPitch = 0.03;
    this.playerRoll = 0;
    this.playerSpeed = 0;
    this.playerHealth = AIRCRAFT_MAP[this.aircraftId].maxHealth;
    this.playerBoost = 100;
    this.playerRig.group.visible = true;
    this.playerRig.group.position.copy(this.playerPos);
    _euler.set(this.playerPitch, this.playerHeading, 0, 'YXZ');
    this.playerRig.group.quaternion.setFromEuler(_euler);
    this.tarmacCamAngle = 0.72;
    this.emitHud();
  }

  public previewAircraftOnTarmac(id: AircraftId): void {
    this.switchAircraft(id, true);
    if (this.phase === 'tarmac') {
      const runwayY = Math.max(5.2, getTerrainHeight(-315, 326)) + 1.55;
      this.playerPos.set(-315, runwayY, 326);
      this.playerRig.group.position.copy(this.playerPos);
      _euler.set(0.03, 0, 0, 'YXZ');
      this.playerRig.group.quaternion.setFromEuler(_euler);
      this.emitHud();
    }
  }

  public stealAndBeginTakeoff(opts: {
    aircraftId: AircraftId;
    stolen: boolean;
    heatStars: number;
    heistCash: number;
    autoMission?: MissionType;
    takeoffLine: string;
  }): void {
    this.audio.unlock();
    this.radio.start();
    this.radioSwitchSeq++;
    this.switchAircraft(opts.aircraftId, true);
    this.started = true;
    this.phase = 'takeoff';
    this.wasted = false;
    this.isStolenPlane = opts.stolen;
    this.pendingAutoMission = opts.autoMission ?? null;
    this.takeoffProgress = 0;
    this.takeoffThrottleLatch = false;

    const runwayY = Math.max(5.2, getTerrainHeight(-315, 336)) + 1.55;
    this.playerPos.set(-315, runwayY, 336);
    this.playerHeading = 0;
    this.playerPitch = 0.02;
    this.playerRoll = 0;
    this.playerSpeed = 4;
    this.playerHealth = AIRCRAFT_MAP[opts.aircraftId].maxHealth;
    this.playerBoost = 100;
    this.invulnerableTimer = 3.5;

    // Position chase cam low behind tail on Runway 27
    this.camPos.set(-315, runwayY + 4.8, 358);
    this.camLook.set(-315, runwayY + 2.2, 290);

    if (opts.heistCash > 0) {
      this.cash += opts.heistCash;
      this.score += opts.heistCash;
    }

    if (opts.heatStars > 0) {
      this.escalateWanted(opts.heatStars, `STOLEN ${AIRCRAFT_MAP[opts.aircraftId].name.toUpperCase()} — RUNWAY ESCAPE`);
    } else {
      this.showBanner(
        opts.stolen ? 'AIRCRAFT SWIPED — RUNWAY 27' : 'CLEARED FOR TAKEOFF',
        'Hold Shift / W for full throttle · Pull S to lift off',
        opts.stolen ? 'gold' : 'cyan',
        3.6,
      );
    }

    this.sayPartnerLine(opts.takeoffLine, 5.2);
    this.audio.playChime(opts.heatStars > 0 ? 'wanted' : 'ring');
    this.emitHud();
  }

  public triggerTakeoffFullThrottle(): void {
    if (this.phase === 'takeoff') {
      this.takeoffThrottleLatch = true;
    }
  }

  public addPartnerBond(delta: number): void {
    this.partnerBond = Math.max(0, Math.min(100, this.partnerBond + delta));
    this.emitHud();
  }

  public sayPartnerLine(line: string, durationSec = 4.2): void {
    this.partnerSubtitle = line;
    this.partnerSubtitleUntil = this.elapsed + durationSec;
  }

  public jamWantedWithMaya(): void {
    if (this.wantedLevel <= 0) return;
    this.wantedLevel = Math.max(0, this.wantedLevel - 1);
    if (this.wantedLevel === 0) {
      this.clearPursuers();
      this.evading = false;
      this.evadeTimer = 0;
    }
    this.audio.playChime('ring');
    this.showBanner('MAYA SPOOFED RADAR', 'Wanted Level reduced by 1 Star', 'cyan', 2.8);
    this.sayPartnerLine(MAYA_QUIPS.jamSuccess, 4.2);
    this.emitHud();
  }

  public boostMoraleWithMaya(): void {
    const spec = AIRCRAFT_MAP[this.aircraftId];
    this.playerBoost = 100;
    this.playerHealth = Math.min(spec.maxHealth, this.playerHealth + Math.round(spec.maxHealth * 0.25));
    this.audio.playChime('ring');
    this.sayPartnerLine(MAYA_QUIPS.moraleBoost, 4.0);
    this.emitHud();
  }

  public respawn(): void {
    this.audio.unlock();
    this.wasted = false;
    this.wastedReason = '';
    this.missionResult = null;
    this.phase = 'flying';
    this.clearPursuers();
    this.wantedLevel = 0;
    this.evading = false;
    this.evadeTimer = 0;
    this.resetPlayerToAirspace();
    this.showBanner('BACK IN THE SKY', 'Aircraft patched up at Solara Strip', 'cyan', 2.6);
    this.sayPartnerLine("Wreck another bird like that and I'm flying solo. Keep it clean this time.", 4.2);
    this.emitHud();
  }

  public dismissMissionResult(): void {
    if (!this.missionResult) return;
    const wasWasted = this.wasted;
    this.missionResult = null;
    if (wasWasted) {
      this.respawn();
      return;
    }
    this.invulnerableTimer = Math.max(this.invulnerableTimer, 1.5);
    this.emitHud();
  }

  public retryLastMission(): void {
    const lastType = this.missionResult?.missionType;
    if (!lastType || lastType === 'freeroam') return;
    const wasWasted = this.wasted;
    this.missionResult = null;
    if (wasWasted) {
      this.wasted = false;
      this.wastedReason = '';
      this.phase = 'flying';
      this.clearPursuers();
      this.wantedLevel = 0;
      this.evading = false;
      this.evadeTimer = 0;
      this.resetPlayerToAirspace();
    } else {
      this.invulnerableTimer = Math.max(this.invulnerableTimer, 2.0);
    }
    this.startMission(lastType);
  }

  public switchAircraft(id: AircraftId, silent = false): void {
    if (id === this.aircraftId && !silent) return;
    this.audio.unlock();
    this.scene.remove(this.playerRig.group);
    this.aircraftId = id;
    const spec = AIRCRAFT_MAP[id];
    this.playerRig = buildPlayerAircraft(id);
    this.playerRig.group.position.copy(this.playerPos);
    this.scene.add(this.playerRig.group);

    this.playerHealth = spec.maxHealth;
    this.playerSpeed = Math.max(spec.minSpeed, Math.min(spec.maxSpeed, Math.max(this.playerSpeed, spec.baseSpeed)));
    this.invulnerableTimer = 1.2;

    if (!silent) {
      this.spawnExplosion(this.playerPos, 0x38bdf8, 8, 2.2);
      this.showBanner(spec.name.toUpperCase(), spec.role, 'cyan', 2.2);
    }
    this.emitHud();
  }

  public setTimeOfDay(tod: TimeOfDay): void {
    this.timeOfDay = tod;
    this.applyTimeOfDay(tod);
    this.applyAtmosphereVisuals();
    this.emitHud();
  }

  public setWeatherMode(mode: WeatherMode): void {
    this.weatherMode = mode;
    if (mode === 'auto') {
      this.weatherChangeTimer = 28;
      this.showBanner('WEATHER: DYNAMIC', 'Solara Bay skies will shift automatically', 'cyan', 2.2);
    } else {
      this.weatherCondition = mode;
      this.showBanner(`WEATHER: ${WEATHER_PROFILES[mode].label.toUpperCase()}`, 'Atmosphere transitioning', 'cyan', 2.2);
    }
    this.emitHud();
  }

  public cycleWeatherMode(): void {
    const order: WeatherMode[] = ['auto', 'clear', 'partly_cloudy', 'overcast', 'light_rain'];
    const next = order[(order.indexOf(this.weatherMode) + 1) % order.length];
    this.setWeatherMode(next);
  }

  public cycleCamera(): void {
    const order: CameraMode[] = ['chase', 'action', 'cockpit'];
    const next = order[(order.indexOf(this.cameraMode) + 1) % order.length];
    this.cameraMode = next;
    this.emitHud();
  }

  public setInvertPitch(invert: boolean): void {
    this.invertPitch = invert;
  }

  public setMuted(muted: boolean): void {
    this.audio.setMuted(muted);
    this.radio.setMuted(muted);
  }

  public setSpeechDucking(active: boolean): void {
    this.audio.setSpeechDucking(active);
    this.radio.setSpeechDucking(active);
  }

  public cycleRadioStation(): void {
    this.audio.unlock();
    this.radio.cycleStation();
    this.radioSwitchSeq++;
    this.emitHud();
  }

  public playRadioSquelch(kind: 'in' | 'out'): void {
    this.audio.unlock();
    this.audio.playRadioSquelch(kind);
  }

  public triggerWantedTest(): void {
    this.audio.unlock();
    if (!this.started || this.wasted) return;
    this.escalateWanted(Math.min(5, this.wantedLevel + 1), 'AIR PATROL ALERT');
  }

  public startMission(type: MissionType): void {
    this.audio.unlock();
    this.clearMissionObjects();
    this.missionType = type;
    this.missionTimeLeft = null;
    this.missionProgress = 0;
    this.missionTotal = 0;
    this.missionCashEarned = 0;
    this.missionRpEarned = 0;
    this.missionResult = null;

    if (type !== 'freeroam') {
      this.missionInstanceId++;
      this.audio.playChime('ring');
    }

    if (type === 'freeroam') {
      this.showBanner('FREE ROAM', 'Explore Solara Bay, pull stunts, or provoke Air Patrol', 'cyan', 2.6);
      this.emitHud();
      return;
    }

    if (type === 'stunt_rings') {
      const ringDefs: Array<[number, number, number, number]> = [
        [-170, 48, 210, 0.5],
        [-35, 58, 120, 0.4],
        [98, 62, 42, 0.0],
        [165, 14, 232, 0.0], // Under the Suspension Bridge!
        [245, 52, 290, -0.7],
        [330, 88, 95, -1.4],
        [265, 92, -95, -2.2],
        [45, 68, -110, 1.4],
      ];
      this.missionTotal = ringDefs.length;
      this.currentRingIndex = 0;
      this.missionTimeLeft = 95;

      ringDefs.forEach(([x, y, z, rotY], idx) => {
        const ringGroup = new THREE.Group();
        const mat = new THREE.MeshStandardMaterial({
          color: idx === 0 ? 0xfacc15 : 0xf59e0b,
          emissive: idx === 0 ? 0xfacc15 : 0xd97706,
          emissiveIntensity: idx === 0 ? 1.8 : 0.65,
          roughness: 0.25,
          metalness: 0.5,
        });
        const torus = new THREE.Mesh(new THREE.TorusGeometry(13, 1.1, 10, 28), mat);
        ringGroup.add(torus);
        ringGroup.position.set(x, y, z);
        ringGroup.rotation.y = rotY;
        ringGroup.visible = idx <= 1;
        this.scene.add(ringGroup);

        this.stuntRings.push({
          position: new THREE.Vector3(x, y, z),
          rotationY: rotY,
          radius: 16.5,
          mesh: ringGroup,
          cleared: false,
        });
      });

      this.showBanner('STUNT RING CIRCUIT', 'Thread all 8 golden gates including under the bridge!', 'gold', 3.4);
      this.emitHud();
      return;
    }

    if (type === 'smuggler_drop') {
      this.missionTotal = 2;
      this.missionProgress = 0;
      this.dropPhase = 'pickup';
      this.missionTimeLeft = 105;
      // Pickup over Cargo Port
      this.spawnDropBeacon(new THREE.Vector3(210, 32, 375), 0x10b981);
      this.showBanner('SMUGGLER AIR-DROP', 'Collect contraband at Industrial Port, then deliver to Downtown!', 'green', 3.6);
      this.emitHud();
      return;
    }

    if (type === 'sky_bounty') {
      this.missionTotal = 3;
      this.missionProgress = 0;
      this.missionTimeLeft = 115;

      const blimpConfigs = [
        { cx: 90, cz: 10, r: 165, alt: 112, speed: 0.22, angle: 0.2 },
        { cx: -115, cz: 90, r: 140, alt: 96, speed: -0.25, angle: 2.1 },
        { cx: 245, cz: 215, r: 135, alt: 104, speed: 0.24, angle: 4.2 },
      ];

      blimpConfigs.forEach((cfg, idx) => {
        const root = buildCargoBlimp();
        const px = cfg.cx + Math.cos(cfg.angle) * cfg.r;
        const pz = cfg.cz + Math.sin(cfg.angle) * cfg.r;
        root.position.set(px, cfg.alt, pz);
        this.scene.add(root);

        this.bountyBlimps.push({
          id: this.nextEntityId++,
          name: `Smuggler Blimp #${idx + 1}`,
          position: root.position,
          radius: 13.5,
          health: 120,
          alive: true,
          root,
          orbitCenter: new THREE.Vector3(cfg.cx, cfg.alt, cfg.cz),
          orbitRadius: cfg.r,
          orbitAngle: cfg.angle,
          orbitSpeed: cfg.speed,
          altitude: cfg.alt,
        });
      });

      this.showBanner('SKY BOUNTY', 'Intercept and shoot down 3 Smuggler Blimps (Space / F)', 'red', 3.5);
      this.emitHud();
    }
  }

  public cycleMission(): void {
    const order: MissionType[] = ['stunt_rings', 'smuggler_drop', 'sky_bounty', 'freeroam'];
    const idx = order.indexOf(this.missionType);
    this.startMission(order[(idx + 1) % order.length]);
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    this.unbindEvents();
    this.rainLines.geometry.dispose();
    this.rainMat.dispose();
    this.composer?.dispose();
    this.radio.dispose();
    this.audio.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }

  // -------------------- Setup & Theme --------------------

  private initRainSystem(): void {
    const count = this.rainCount;
    this.rainPositions = new Float32Array(count * 6);
    this.rainOffsets = new Float32Array(count * 3);

    const spreadX = 160;
    const spreadY = 95;
    const spreadZ = 160;

    for (let i = 0; i < count; i++) {
      this.rainOffsets[i * 3] = (Math.random() - 0.5) * spreadX;
      this.rainOffsets[i * 3 + 1] = (Math.random() - 0.5) * spreadY;
      this.rainOffsets[i * 3 + 2] = (Math.random() - 0.5) * spreadZ;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    this.rainMat = new THREE.LineBasicMaterial({
      color: 0xdbeafe,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });

    this.rainLines = new THREE.LineSegments(geo, this.rainMat);
    this.rainLines.frustumCulled = false;
    this.rainLines.visible = false;
    this.scene.add(this.rainLines);
  }

  private applyTimeOfDay(tod: TimeOfDay): void {
    this.world.updateTheme(tod);
    if (tod === 'sunset') {
      this.baseSkyHex = 0xf4b28c;
      this.baseFogHex = 0xf09c72;
      this.baseFogDensity = 0.00056;
      this.baseSunIntensity = 2.55;
      this.baseHemiIntensity = 0.92;
      this.baseRimIntensity = 0.85;
      this.sunLight.color.setHex(0xffcb8c);
      this.sunLight.position.set(320, 180, -240);
      this.hemiLight.color.setHex(0x88c4f4);
      this.hemiLight.groundColor.setHex(0x52344d);
      this.rimLight.color.setHex(0xff5e94);
      this.renderer.toneMappingExposure = 1.16;
      if (this.bloomPass) {
        this.bloomPass.strength = 0.42;
        this.bloomPass.radius = 0.55;
        this.bloomPass.threshold = 0.82;
      }
      if (this.gradePass) {
        (this.gradePass.uniforms.uHighlightTint.value as THREE.Color).setRGB(1.07, 0.99, 0.91);
        (this.gradePass.uniforms.uShadowTint.value as THREE.Color).setRGB(1.04, 0.95, 1.07);
        this.gradePass.uniforms.uSaturation.value = 1.19;
        this.gradePass.uniforms.uContrast.value = 1.07;
        this.gradePass.uniforms.uVignette.value = 0.25;
      }
    } else if (tod === 'noon') {
      this.baseSkyHex = 0x7cc6f7;
      this.baseFogHex = 0x99d6fa;
      this.baseFogDensity = 0.00044;
      this.baseSunIntensity = 2.65;
      this.baseHemiIntensity = 0.98;
      this.baseRimIntensity = 0.45;
      this.sunLight.color.setHex(0xfff7e6);
      this.sunLight.position.set(160, 420, 120);
      this.hemiLight.color.setHex(0xbde4ff);
      this.hemiLight.groundColor.setHex(0x526b5c);
      this.rimLight.color.setHex(0x38bdf8);
      this.renderer.toneMappingExposure = 1.08;
      if (this.bloomPass) {
        this.bloomPass.strength = 0.24;
        this.bloomPass.radius = 0.42;
        this.bloomPass.threshold = 0.88;
      }
      if (this.gradePass) {
        (this.gradePass.uniforms.uHighlightTint.value as THREE.Color).setRGB(1.03, 1.01, 0.97);
        (this.gradePass.uniforms.uShadowTint.value as THREE.Color).setRGB(0.97, 1.0, 1.04);
        this.gradePass.uniforms.uSaturation.value = 1.15;
        this.gradePass.uniforms.uContrast.value = 1.06;
        this.gradePass.uniforms.uVignette.value = 0.18;
      }
    } else {
      this.baseSkyHex = 0x0b1224;
      this.baseFogHex = 0x131730;
      this.baseFogDensity = 0.00066;
      this.baseSunIntensity = 1.25;
      this.baseHemiIntensity = 0.78;
      this.baseRimIntensity = 0.7;
      this.sunLight.color.setHex(0x94b8ff);
      this.sunLight.position.set(-220, 280, -180);
      this.hemiLight.color.setHex(0x365285);
      this.hemiLight.groundColor.setHex(0x18152b);
      this.rimLight.color.setHex(0xff3d8b);
      this.renderer.toneMappingExposure = 1.28;
      if (this.bloomPass) {
        this.bloomPass.strength = 0.66;
        this.bloomPass.radius = 0.62;
        this.bloomPass.threshold = 0.7;
      }
      if (this.gradePass) {
        (this.gradePass.uniforms.uHighlightTint.value as THREE.Color).setRGB(1.02, 0.99, 1.06);
        (this.gradePass.uniforms.uShadowTint.value as THREE.Color).setRGB(0.98, 0.97, 1.08);
        this.gradePass.uniforms.uSaturation.value = 1.23;
        this.gradePass.uniforms.uContrast.value = 1.09;
        this.gradePass.uniforms.uVignette.value = 0.3;
      }
    }
  }

  private applyAtmosphereVisuals(): void {
    const overcastSkyHex =
      this.timeOfDay === 'sunset'
        ? 0x706c7a
        : this.timeOfDay === 'noon'
          ? 0x7b8ea3
          : 0x0c1320;
    const overcastFogHex =
      this.timeOfDay === 'sunset'
        ? 0x676473
        : this.timeOfDay === 'noon'
          ? 0x77899c
          : 0x0d1524;

    const greyMix = THREE.MathUtils.clamp((this.cloudDensity - 0.15) * 0.92 + this.rainIntensity * 0.2, 0, 0.92);
    _skyColorA.setHex(this.baseSkyHex);
    _skyColorB.setHex(overcastSkyHex);
    _skyColorA.lerp(_skyColorB, greyMix);
    if (this.scene.background instanceof THREE.Color) {
      this.scene.background.copy(_skyColorA);
    } else {
      this.scene.background = _skyColorA.clone();
    }

    _fogColorA.setHex(this.baseFogHex);
    _fogColorB.setHex(overcastFogHex);
    _fogColorA.lerp(_fogColorB, greyMix);
    this.fog.color.copy(_fogColorA);
    this.fog.density = this.baseFogDensity * this.fogMultiplier;

    this.sunLight.intensity = this.baseSunIntensity * this.sunDim;
    this.hemiLight.intensity = this.baseHemiIntensity * (0.82 + 0.18 * this.sunDim);
    this.rimLight.intensity = this.baseRimIntensity * (0.45 + 0.55 * this.sunDim);

    this.world.updateWeatherVisuals(this.timeOfDay, this.cloudDensity, this.rainIntensity);
  }

  private stepWeather(dt: number): void {
    if (this.weatherMode === 'auto') {
      this.weatherChangeTimer -= dt;
      if (this.weatherChangeTimer <= 0) {
        this.autoWeatherIndex = (this.autoWeatherIndex + 1) % AUTO_WEATHER_SEQUENCE.length;
        const nextCond = AUTO_WEATHER_SEQUENCE[this.autoWeatherIndex];
        this.weatherCondition = nextCond;
        this.weatherChangeTimer = 34 + Math.random() * 18;
        if (this.started && !this.wasted && (!this.activeBanner || this.elapsed > this.activeBanner.expiresAt)) {
          const msg =
            nextCond === 'light_rain'
              ? 'Light rain rolling across Solara Bay · Reduced visibility'
              : nextCond === 'overcast'
                ? 'Heavy cloud deck moving in over downtown'
                : nextCond === 'clear'
                  ? 'Skies clearing across the bay'
                  : 'Coastal clouds building on the horizon';
          this.showBanner(WEATHER_PROFILES[nextCond].label.toUpperCase(), msg, 'cyan', 2.8);
        }
      }
    } else {
      this.weatherCondition = this.weatherMode;
    }

    const target = WEATHER_PROFILES[this.weatherCondition];
    const transitionLambda = this.weatherMode === 'auto' ? 0.34 : 0.95;

    this.cloudDensity = THREE.MathUtils.damp(this.cloudDensity, target.cloudDensity, transitionLambda, dt);
    this.rainIntensity = THREE.MathUtils.damp(this.rainIntensity, target.rainIntensity, transitionLambda * 1.1, dt);
    this.fogMultiplier = THREE.MathUtils.damp(this.fogMultiplier, target.fogMultiplier, transitionLambda, dt);
    this.sunDim = THREE.MathUtils.damp(this.sunDim, target.sunDim, transitionLambda, dt);

    this.applyAtmosphereVisuals();
    this.stepRainStreaks(dt);
  }

  private stepRainStreaks(dt: number): void {
    if (this.rainIntensity < 0.025) {
      this.rainLines.visible = false;
      return;
    }

    this.rainLines.visible = true;
    this.rainMat.opacity = this.rainIntensity * (this.timeOfDay === 'night' ? 0.42 : 0.52);
    this.rainMat.color.setHex(
      this.timeOfDay === 'sunset' ? 0xffe4d6 : this.timeOfDay === 'night' ? 0x93c5fd : 0xe2e8f0,
    );

    const cx = this.camera.position.x;
    const cy = this.camera.position.y;
    const cz = this.camera.position.z;

    const halfX = 80;
    const halfY = 48;
    const halfZ = 80;
    const spanX = halfX * 2;
    const spanY = halfY * 2;
    const spanZ = halfZ * 2;

    const fallSpeed = 64 + this.rainIntensity * 22;
    const windX = 14 + this.rainIntensity * 10;
    const streakLen = 3.2 + this.rainIntensity * 2.2;
    const slantX = windX * 0.055;

    const posAttr = this.rainLines.geometry.attributes.position as THREE.BufferAttribute;
    const posArr = this.rainPositions;
    const offArr = this.rainOffsets;

    for (let i = 0; i < this.rainCount; i++) {
      const oi = i * 3;
      let ox = offArr[oi] + windX * dt;
      let oy = offArr[oi + 1] - fallSpeed * dt;
      let oz = offArr[oi + 2];

      if (oy < -halfY) oy += spanY;
      if (ox > halfX) ox -= spanX;
      if (ox < -halfX) ox += spanX;
      if (oz > halfZ) oz -= spanZ;
      if (oz < -halfZ) oz += spanZ;

      offArr[oi] = ox;
      offArr[oi + 1] = oy;
      offArr[oi + 2] = oz;

      const wx = cx + ox;
      const wy = cy + oy;
      const wz = cz + oz;

      const pi = i * 6;
      posArr[pi] = wx;
      posArr[pi + 1] = wy;
      posArr[pi + 2] = wz;
      posArr[pi + 3] = wx - slantX;
      posArr[pi + 4] = wy + streakLen;
      posArr[pi + 5] = wz;
    }

    posAttr.needsUpdate = true;
  }

  private resetPlayerToAirspace(): void {
    const spec = AIRCRAFT_MAP[this.aircraftId];
    this.playerPos.set(AIRPORT_SPAWN.x, 46, AIRPORT_SPAWN.z);
    this.playerHeading = AIRPORT_SPAWN.heading;
    this.playerPitch = 0.02;
    this.playerRoll = 0;
    this.playerSpeed = spec.baseSpeed;
    this.playerHealth = spec.maxHealth;
    this.playerBoost = 100;
    this.invulnerableTimer = 2.0;

    // Position chase camera right behind aircraft cleanly
    _euler.set(this.playerPitch, this.playerHeading, 0, 'YXZ');
    _quat.setFromEuler(_euler);
    _forward.set(0, 0, -1).applyQuaternion(_quat);
    this.camPos.copy(this.playerPos).addScaledVector(_forward, -24).add(_v1.set(0, 8, 0));
    this.camLook.copy(this.playerPos).addScaledVector(_forward, 25);
  }

  private showBanner(title: string, subtitle: string | undefined, tone: BannerEvent['tone'], durationSec = 2.8): void {
    this.activeBanner = {
      id: this.bannerId++,
      title,
      subtitle,
      tone,
      expiresAt: this.elapsed + durationSec,
    };
  }

  // -------------------- Event Handlers --------------------

  private handleKeyDown = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
      return;
    }
    if (e.repeat) return;
    const code = e.code;

    if (
      code === 'Space' ||
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight'
    ) {
      e.preventDefault();
    }

    this.keys.add(code);
    this.audio.unlock();

    if (this.missionResult) {
      if (code === 'Enter' || code === 'Escape') {
        this.dismissMissionResult();
        return;
      }
      if (code === 'KeyR') {
        this.retryLastMission();
        return;
      }
    }

    if (this.wasted && (code === 'Enter' || code === 'KeyR' || code === 'Space')) {
      this.respawn();
      return;
    }

    if (!this.started) return;
    if (this.phase === 'tarmac') return;

    if (code === 'Digit1') this.switchAircraft('dodo');
    else if (code === 'Digit2') this.switchAircraft('maverick');
    else if (code === 'Digit3') this.switchAircraft('hydra');
    else if (code === 'Digit4') this.switchAircraft('hauler');
    else if (code === 'KeyC') this.cycleCamera();
    else if (code === 'KeyM' && this.phase === 'flying') this.cycleMission();
    else if (code === 'KeyN') this.cycleRadioStation();
    else if (code === 'KeyV') this.cycleWeatherMode();
    else if (code === 'KeyR') this.respawn();
    else if (code === 'KeyF' && this.phase === 'flying') this.firePlayerMissile();
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private handleMouseDown = (e: MouseEvent) => {
    if (e.target !== this.renderer.domElement) return;
    this.audio.unlock();
    if (!this.started || this.wasted) return;
    if (e.button === 0) {
      this.mouseLeftDown = true;
    } else if (e.button === 2) {
      this.firePlayerMissile();
    }
  };

  private handleMouseUp = (e: MouseEvent) => {
    if (e.button === 0) this.mouseLeftDown = false;
  };

  private handleContextMenu = (e: MouseEvent) => {
    if (e.target === this.renderer.domElement) {
      e.preventDefault();
    }
  };

  private handleBlur = () => {
    this.keys.clear();
    this.mouseLeftDown = false;
  };

  private handleResize = () => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    if (this.composer) {
      this.composer.setSize(w, h);
    }
    if (this.bloomPass) {
      this.bloomPass.resolution.set(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5)));
    }
  };

  private handleContextLost = (e: Event) => {
    e.preventDefault();
  };

  private bindEvents(): void {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mouseup', this.handleMouseUp);
    window.addEventListener('contextmenu', this.handleContextMenu);
    window.addEventListener('blur', this.handleBlur);
    window.addEventListener('resize', this.handleResize);
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);
  }

  private unbindEvents(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('mouseup', this.handleMouseUp);
    window.removeEventListener('contextmenu', this.handleContextMenu);
    window.removeEventListener('blur', this.handleBlur);
    window.removeEventListener('resize', this.handleResize);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
  }

  // -------------------- Main Render & Simulation Loop --------------------

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = () => {
    if (this.disposed) return;

    const now = performance.now();
    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = Math.min(rawDt, 0.065);
    this.elapsed += dt;

    this.stepSimulation(dt);
    this.world.stepVisuals(this.camera.position, this.elapsed);

    if (this.composer && !this.isSoftwareGl) {
      if (this.gradePass) {
        const isBoosting =
          this.phase === 'flying' &&
          !this.wasted &&
          (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) &&
          this.playerBoost > 4;
        const speedExcess = THREE.MathUtils.clamp((this.playerSpeed - 85) / 85, 0, 1);
        const targetChromatic = isBoosting ? 0.0055 + speedExcess * 0.004 : speedExcess * 0.0018;
        this.chromaticAmt = THREE.MathUtils.damp(this.chromaticAmt, targetChromatic, 6, dt);
        this.gradePass.uniforms.uChromatic.value = this.chromaticAmt;
      }
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.06) {
      this.hudEmitAccum = 0;
      this.emitHud();
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private stepSimulation(dt: number): void {
    // Animate ocean & multi-layer drifting clouds
    this.world.oceanUniforms.uTime.value = this.elapsed;
    const windBoost = 1.0 + this.cloudDensity * 0.55 + this.rainIntensity * 0.75;
    for (let i = 0; i < this.world.clouds.length; i++) {
      const entry = this.world.clouds[i];
      entry.group.position.x += dt * entry.driftSpeed * windBoost;
      if (entry.group.position.x > 960) entry.group.position.x = -960;
    }

    // Rotate transponder jammer gates
    for (const gate of this.world.jammerGates) {
      gate.mesh.rotation.y += dt * 0.65;
      if (gate.cooldown > 0) gate.cooldown = Math.max(0, gate.cooldown - dt);
    }

    if (!this.started || this.phase === 'title') {
      this.stepTitleAutopilot(dt);
      this.stepWeather(dt);
      this.updateParticles(dt);
      return;
    }

    if (this.phase === 'tarmac') {
      this.stepTarmacScene(dt);
      this.stepWeather(dt);
      this.updateParticles(dt);
      this.updateContactShadow();
      return;
    }

    if (this.phase === 'takeoff') {
      this.stepTakeoffRoll(dt);
      this.stepWantedAndPursuers(dt);
      this.stepWeather(dt);
      this.updateParticles(dt);
      this.updateContactShadow();
      return;
    }

    if (this.wasted) {
      // Dramatic slow-orbit GTA WASTED camera
      this.titleOrbitAngle += dt * 0.35;
      this.camPos.set(
        this.playerPos.x + Math.cos(this.titleOrbitAngle) * 38,
        Math.max(12, this.playerPos.y + 18),
        this.playerPos.z + Math.sin(this.titleOrbitAngle) * 38,
      );
      this.camera.position.lerp(this.camPos, 1 - Math.exp(-3 * dt));
      this.camera.lookAt(this.playerPos);
      this.stepWeather(dt);
      this.audio.updateContinuous(false, 0, false, 'prop', 0, this.elapsed, this.rainIntensity);
      this.updateParticles(dt);
      return;
    }

    this.stepPlayerFlight(dt);
    this.stepWeapons(dt);
    this.stepProjectiles(dt);
    this.stepWantedAndPursuers(dt);
    this.stepMissions(dt);
    this.stepFreeRoamStunts(dt);
    this.updateCamera(dt);
    this.stepWeather(dt);
    this.updateParticles(dt);
    this.updateContactShadow();
  }

  private stepTarmacScene(dt: number): void {
    // Slow cinematic GTA hero orbit around parked aircraft on Solara Strip tarmac
    this.tarmacCamAngle += dt * 0.14;
    const radius = 16.5;
    const targetX = this.playerPos.x + Math.sin(this.tarmacCamAngle) * radius;
    const targetZ = this.playerPos.z + Math.cos(this.tarmacCamAngle) * radius;
    const targetY = this.playerPos.y + 3.6 + Math.sin(this.tarmacCamAngle * 0.7) * 0.6;

    this.camPos.x = THREE.MathUtils.damp(this.camPos.x, targetX, 3.5, dt);
    this.camPos.y = THREE.MathUtils.damp(this.camPos.y, targetY, 3.5, dt);
    this.camPos.z = THREE.MathUtils.damp(this.camPos.z, targetZ, 3.5, dt);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.playerPos.x, this.playerPos.y + 0.6, this.playerPos.z - 1.0);

    // Gentle idle prop spin on the tarmac
    for (const prop of this.playerRig.propellers) {
      prop.rotation.z += dt * 6.5;
    }
    for (const burner of this.playerRig.afterburners) {
      burner.scale.set(0.55, 0.35, 0.55);
    }

    this.audio.updateContinuous(false, 0, false, AIRCRAFT_MAP[this.aircraftId].engineType, 0, this.elapsed, this.rainIntensity);
  }

  private stepTakeoffRoll(dt: number): void {
    const spec = AIRCRAFT_MAP[this.aircraftId];
    const throttleHeld =
      this.takeoffThrottleLatch ||
      this.keys.has('ShiftLeft') ||
      this.keys.has('ShiftRight') ||
      this.keys.has('KeyW') ||
      this.keys.has('ArrowUp') ||
      this.keys.has('Space');
    const pullUpHeld = this.keys.has('KeyS') || this.keys.has('ArrowDown');

    // Auto-roll gently even if player hasn't hit throttle yet, surge aggressively when holding throttle!
    const accel = throttleHeld ? 32 : 12;
    const liftoffSpeed = Math.max(54, spec.baseSpeed * 0.92);
    this.playerSpeed = Math.min(liftoffSpeed * 1.15, this.playerSpeed + accel * dt);
    this.takeoffProgress = THREE.MathUtils.clamp(this.playerSpeed / liftoffSpeed, 0, 1);

    // Subtle runway steering with A/D
    const steerLeft = this.keys.has('KeyA') || this.keys.has('ArrowLeft');
    const steerRight = this.keys.has('KeyD') || this.keys.has('ArrowRight');
    const steer = (steerLeft ? 1 : 0) - (steerRight ? 1 : 0);
    this.playerHeading = THREE.MathUtils.clamp(this.playerHeading + steer * 0.38 * dt, -0.22, 0.22);

    // Advance straight down Runway 27 (-Z)
    this.playerPos.x -= Math.sin(this.playerHeading) * this.playerSpeed * dt;
    this.playerPos.z -= Math.cos(this.playerHeading) * this.playerSpeed * dt;
    const runwayY = Math.max(5.2, getTerrainHeight(this.playerPos.x, this.playerPos.z)) + 1.55;
    this.playerPos.y = runwayY;

    // Slight nose lift as speed nears rotation speed (V1)
    const targetPitch = this.takeoffProgress > 0.6 ? (this.takeoffProgress - 0.6) * 0.32 : 0.02;
    this.playerPitch = THREE.MathUtils.damp(this.playerPitch, targetPitch, 5.0, dt);

    _euler.set(this.playerPitch, this.playerHeading, 0, 'YXZ');
    _quat.setFromEuler(_euler);
    this.playerRig.group.position.copy(this.playerPos);
    this.playerRig.group.quaternion.copy(_quat);

    // Spin props, flare jet afterburners, kick up runway exhaust/dust puffs
    for (const prop of this.playerRig.propellers) {
      prop.rotation.z += (14 + this.playerSpeed * 0.55) * dt;
    }
    for (const burner of this.playerRig.afterburners) {
      const flare = throttleHeld ? 1.5 + Math.sin(this.elapsed * 40) * 0.25 : 0.75;
      burner.scale.set(1.15, flare, 1.15);
      (burner.material as THREE.MeshBasicMaterial).color.setHex(throttleHeld ? 0x38bdf8 : 0xf97316);
    }

    this.trailTimer += dt;
    if (this.trailTimer > 0.055 && this.playerSpeed > 14) {
      this.trailTimer = 0;
      _v1.set(this.playerPos.x, runwayY - 1.1, this.playerPos.z + 3.2);
      this.spawnParticle(_v1, _v2.set((Math.random() - 0.5) * 4, 2.2, 6), 0xe2e8f0, 0.5, 0.55, 2.1);
    }

    // Dynamic low-slung runway camera hugging behind tail
    this.camPos.x = THREE.MathUtils.damp(this.camPos.x, this.playerPos.x + Math.sin(this.playerHeading) * 19, 9, dt);
    this.camPos.y = THREE.MathUtils.damp(this.camPos.y, runwayY + 4.8, 9, dt);
    this.camPos.z = THREE.MathUtils.damp(this.camPos.z, this.playerPos.z + Math.cos(this.playerHeading) * 19, 9, dt);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.playerPos.x, runwayY + 2.0, this.playerPos.z - 28);
    this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 60 + this.takeoffProgress * 12, 4, dt);
    this.camera.updateProjectionMatrix();

    this.audio.updateContinuous(
      true,
      this.playerSpeed / spec.maxSpeed,
      throttleHeld,
      spec.engineType,
      this.wantedLevel > 0 ? 0.5 : 0,
      this.elapsed,
      this.rainIntensity,
    );

    // Liftoff trigger: pull up once > 68% speed OR automatically rotate smoothly at full speed / runway threshold!
    const readyToLift = (this.takeoffProgress >= 0.68 && pullUpHeld) || this.takeoffProgress >= 0.99 || this.playerPos.z < 152;
    if (readyToLift) {
      this.phase = 'flying';
      this.playerSpeed = Math.max(spec.baseSpeed, this.playerSpeed * 1.05);
      this.playerPitch = 0.34; // crisp upward climb off the runway!
      this.playerPos.y = runwayY + 3.2;
      this.invulnerableTimer = 2.0;
      this.audio.playChime('mission');
      this.showBanner('AIRBORNE!', `${spec.name} climbing out of Solara Strip`, 'gold', 2.6);
      this.sayPartnerLine(this.wantedLevel > 0 ? MAYA_QUIPS.liftoffHot : MAYA_QUIPS.liftoffClean, 4.4);

      if (this.pendingAutoMission) {
        const m = this.pendingAutoMission;
        this.pendingAutoMission = null;
        this.startMission(m);
      }
      this.emitHud();
    }
  }

  private stepTitleAutopilot(dt: number): void {
    this.titleOrbitAngle += dt * 0.16;
    const r = 215;
    const px = 95 + Math.cos(this.titleOrbitAngle) * r;
    const pz = -10 + Math.sin(this.titleOrbitAngle) * r;
    const py = 82 + Math.sin(this.titleOrbitAngle * 2) * 10;

    this.playerPos.set(px, py, pz);
    this.playerHeading = -this.titleOrbitAngle;
    this.playerPitch = Math.cos(this.titleOrbitAngle * 2) * 0.08;
    this.playerRoll = 0.28;

    _euler.set(this.playerPitch, this.playerHeading, this.playerRoll, 'YXZ');
    this.playerRig.group.position.copy(this.playerPos);
    this.playerRig.group.quaternion.setFromEuler(_euler);

    for (const prop of this.playerRig.propellers) {
      prop.rotation.z += dt * 32;
    }

    // Cinematic GTA establishing shot trailing the plane over Downtown Solara
    _forward.set(0, 0, -1).applyQuaternion(this.playerRig.group.quaternion);
    _right.set(1, 0, 0).applyQuaternion(this.playerRig.group.quaternion);
    this.camPos
      .copy(this.playerPos)
      .addScaledVector(_forward, -22)
      .addScaledVector(_right, 10)
      .add(_v1.set(0, 7, 0));

    this.camera.position.copy(this.camPos);
    this.camera.lookAt(95, 52, -10);
  }

  private stepPlayerFlight(dt: number): void {
    const spec = AIRCRAFT_MAP[this.aircraftId];
    if (this.invulnerableTimer > 0) this.invulnerableTimer = Math.max(0, this.invulnerableTimer - dt);
    if (this.missionResult) {
      this.invulnerableTimer = Math.max(this.invulnerableTimer, 1.0);
    }
    if (this.cannonTimer > 0) this.cannonTimer = Math.max(0, this.cannonTimer - dt);
    if (this.missileTimer > 0) this.missileTimer = Math.max(0, this.missileTimer - dt);

    // Pitch input
    const rawPitchUp = this.keys.has('KeyS') || this.keys.has('ArrowDown');
    const rawPitchDown = this.keys.has('KeyW') || this.keys.has('ArrowUp');
    let pitchInput = (rawPitchUp ? 1 : 0) - (rawPitchDown ? 1 : 0);
    if (this.invertPitch) pitchInput = -pitchInput;

    // Bank / Turn input
    const rollLeft = this.keys.has('KeyA') || this.keys.has('ArrowLeft');
    const rollRight = this.keys.has('KeyD') || this.keys.has('ArrowRight');
    const bankInput = (rollLeft ? 1 : 0) - (rollRight ? 1 : 0);

    // Fine rudder yaw
    const yawLeft = this.keys.has('KeyQ');
    const yawRight = this.keys.has('KeyE');
    const rudderInput = (yawLeft ? 1 : 0) - (yawRight ? 1 : 0);

    // Throttle / Boost / Airbrake
    const wantsBoost = (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) && this.playerBoost > 3;
    const braking = this.keys.has('KeyX') || this.keys.has('ControlLeft');

    if (wantsBoost) {
      this.playerBoost = Math.max(0, this.playerBoost - dt * 26);
    } else {
      this.playerBoost = Math.min(100, this.playerBoost + dt * 15);
    }

    const targetSpeed = wantsBoost
      ? spec.boostSpeed
      : braking
        ? spec.minSpeed
        : spec.baseSpeed + (pitchInput < 0 ? 10 : pitchInput > 0 ? -6 : 0);

    this.playerSpeed = THREE.MathUtils.damp(this.playerSpeed, targetSpeed, wantsBoost ? 4.2 : 2.6, dt);

    // Apply pitch cleanly with soft level damping when neutral
    if (pitchInput !== 0) {
      this.playerPitch += pitchInput * spec.pitchRate * dt;
    } else {
      this.playerPitch = THREE.MathUtils.damp(this.playerPitch, 0, 1.35, dt);
    }
    this.playerPitch = THREE.MathUtils.clamp(this.playerPitch, -1.18, 1.18);

    // Bank roll + coordinated arcade yaw turn
    const maxBank = 1.28; // ~73 degrees (allows stylish Knife Flight!)
    if (bankInput !== 0) {
      this.playerRoll = THREE.MathUtils.damp(this.playerRoll, bankInput * maxBank, spec.rollRate * 2.1, dt);
    } else {
      this.playerRoll = THREE.MathUtils.damp(this.playerRoll, 0, 3.2, dt);
    }

    const bankTurnRate = Math.sin(this.playerRoll) * spec.yawRate * 1.15;
    this.playerHeading += (bankTurnRate + rudderInput * spec.yawRate * 0.72) * dt;

    // Soft airspace boundary tether so player stays in scenic Solara Bay
    const distFromCenter = Math.hypot(this.playerPos.x - 20, this.playerPos.z - 20);
    if (distFromCenter > 860) {
      const toCenterAngle = Math.atan2(-(20 - this.playerPos.x), -(20 - this.playerPos.z));
      let diff = toCenterAngle - this.playerHeading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.playerHeading += Math.sign(diff) * Math.min(Math.abs(diff), dt * 1.45);
      if (!this.activeBanner || this.elapsed > this.activeBanner.expiresAt) {
        this.showBanner('AIRSPACE PERIMETER', 'Returning to Solara Bay', 'cyan', 1.8);
      }
    }

    // Apply orientation & advance forward
    _euler.set(this.playerPitch, this.playerHeading, this.playerRoll, 'YXZ');
    _quat.setFromEuler(_euler);
    _forward.set(0, 0, -1).applyQuaternion(_quat);

    this.playerPos.addScaledVector(_forward, this.playerSpeed * dt);

    // Ceiling clamp
    if (this.playerPos.y > 320) {
      this.playerPos.y = 320;
      if (this.playerPitch > 0) this.playerPitch *= 0.9;
    }

    this.playerRig.group.position.copy(this.playerPos);
    this.playerRig.group.quaternion.copy(_quat);

    // Spin propellers & flare jet afterburners
    const propSpin = (26 + this.playerSpeed * 0.38) * dt;
    for (const prop of this.playerRig.propellers) {
      prop.rotation.z += propSpin;
    }
    for (const burner of this.playerRig.afterburners) {
      const flare = wantsBoost ? 1.55 + Math.sin(this.elapsed * 42) * 0.25 : 0.72 + Math.sin(this.elapsed * 26) * 0.1;
      burner.scale.set(wantsBoost ? 1.25 : 0.85, flare, wantsBoost ? 1.25 : 0.85);
      const mat = burner.material as THREE.MeshBasicMaterial;
      mat.color.setHex(wantsBoost ? 0x38bdf8 : 0xf97316);
    }

    // Wingtip contrails / smoke trails on high bank or boost
    this.trailTimer += dt;
    const trailRate = wantsBoost ? 0.03 : Math.abs(this.playerRoll) > 0.75 ? 0.045 : 0.095;
    if (this.trailTimer >= trailRate) {
      this.trailTimer = 0;
      const trailColor = wantsBoost ? 0xbae6fd : 0xf8fafc;
      for (const offset of this.playerRig.wingtipOffsets) {
        _v1.copy(offset).applyQuaternion(_quat).add(this.playerPos);
        this.spawnParticle(_v1, _v2.set(0, 0, 0), trailColor, 0.35, 0.28, 1.35);
      }
      // Damaged plane emits dark smoke!
      if (this.playerHealth < spec.maxHealth * 0.4) {
        this.spawnParticle(this.playerPos, _v2.set(0, 2.5, 0), 0x334155, 0.7, 0.9, 3.2);
      }
    }

    // Update continuous engine audio + police siren mix
    let nearestCopDist = 9999;
    for (const p of this.pursuers) {
      const d = p.position.distanceTo(this.playerPos);
      if (d < nearestCopDist) nearestCopDist = d;
    }
    const sirenMix = this.wantedLevel > 0 ? Math.max(0, 1 - nearestCopDist / 260) : 0;
    this.audio.updateContinuous(
      true,
      this.playerSpeed / spec.maxSpeed,
      wantsBoost,
      spec.engineType,
      sirenMix,
      this.elapsed,
      this.rainIntensity,
    );

    // Check collisions (terrain, ocean, skyscrapers, bridge, towers)
    this.checkPlayerCollisions();
  }

  private checkPlayerCollisions(): void {
    if (this.invulnerableTimer > 0) return;

    const px = this.playerPos.x;
    const py = this.playerPos.y;
    const pz = this.playerPos.z;

    // Ocean crash
    if (py < 1.6) {
      this.triggerWasted('CRASHED INTO SOLARA BAY');
      return;
    }

    // Terrain crash (allow graceful skid if flying level near airport runway)
    const groundY = getTerrainHeight(px, pz);
    if (py < groundY + 1.8) {
      const onRunway = px > -335 && px < -295 && pz > 130 && pz < 350;
      if (onRunway && Math.abs(this.playerPitch) < 0.25 && Math.abs(this.playerRoll) < 0.3) {
        this.playerPos.y = groundY + 2.2;
        this.playerPitch = Math.max(0, this.playerPitch);
      } else {
        this.triggerWasted('TERRAIN IMPACT');
        return;
      }
    }

    // World AABB obstacles
    const pad = 2.0;
    for (let i = 0; i < this.world.obstacles.length; i++) {
      const ob = this.world.obstacles[i];
      if (
        px > ob.minX - pad &&
        px < ob.maxX + pad &&
        py > ob.minY - pad &&
        py < ob.maxY + pad &&
        pz > ob.minZ - pad &&
        pz < ob.maxZ + pad
      ) {
        this.triggerWasted(`COLLIDED WITH ${ob.label.toUpperCase()}`);
        return;
      }
    }

    // Transponder Jammer Gates (Pay 'n' Spray in the sky!)
    for (const gate of this.world.jammerGates) {
      if (gate.cooldown <= 0 && this.playerPos.distanceTo(gate.position) < gate.radius) {
        gate.cooldown = 16;
        const spec = AIRCRAFT_MAP[this.aircraftId];
        this.playerHealth = spec.maxHealth;
        this.playerBoost = 100;
        const hadHeat = this.wantedLevel > 0;
        if (hadHeat) {
          this.wantedLevel = 0;
          this.evading = false;
          this.evadeTimer = 0;
          this.clearPursuers();
          this.cash += 400;
          this.showBanner('TRANSPONDER SCRAMBLED', 'Wanted Level Cleared · Hull Repaired · +$400', 'cyan', 3.2);
        } else {
          this.showBanner('AIRCRAFT SERVICED', 'Hull Repaired & Boost Refilled', 'cyan', 2.4);
        }
        this.audio.playChime('mission');
        this.spawnExplosion(gate.position, 0x22d3ee, 10, 2.8);
      }
    }
  }

  private triggerWasted(reason: string): void {
    if (this.wasted) return;
    this.wasted = true;
    this.wastedReason = reason;
    this.playerHealth = 0;
    this.shakeIntensity = 2.2;
    this.spawnExplosion(this.playerPos, 0xf97316, 22, 4.5);
    this.spawnExplosion(this.playerPos, 0xfef08a, 10, 3.0);
    this.audio.playExplosion(true);
    this.audio.playChime('wasted');

    if (this.missionType !== 'freeroam') {
      const mLabel =
        this.missionType === 'stunt_rings'
          ? 'Stunt Ring Circuit'
          : this.missionType === 'smuggler_drop'
            ? 'Smuggler Air-Drop'
            : 'Sky Bounty';
      const unitLabel =
        this.missionType === 'stunt_rings'
          ? 'GATES'
          : this.missionType === 'smuggler_drop'
            ? 'STAGES'
            : 'BLIMPS';
      this.missionResult = {
        id: ++this.missionResultId,
        outcome: 'failed',
        missionType: this.missionType,
        missionLabel: mLabel,
        reason,
        cashEarned: this.missionCashEarned,
        rpGained: this.missionRpEarned,
        progressText: `${this.missionProgress} / ${this.missionTotal} ${unitLabel}`,
        timeRemaining: this.missionTimeLeft !== null ? Math.max(0, Math.ceil(this.missionTimeLeft)) : null,
      };
      this.clearMissionObjects();
      this.missionType = 'freeroam';
      this.missionTimeLeft = null;
    }

    this.emitHud();
  }

  private damagePlayer(amount: number): void {
    if (this.invulnerableTimer > 0 || this.wasted) return;
    this.playerHealth = Math.max(0, this.playerHealth - amount);
    this.shakeIntensity = Math.min(1.6, this.shakeIntensity + 0.55);
    if (this.playerHealth <= 0) {
      this.triggerWasted('SHOT DOWN BY AIR PATROL');
    }
  }

  // -------------------- Weapons & Targeting --------------------

  private findLockTarget(): TargetableEntity | null {
    _euler.set(this.playerPitch, this.playerHeading, this.playerRoll, 'YXZ');
    _quat.setFromEuler(_euler);
    _forward.set(0, 0, -1).applyQuaternion(_quat);

    let best: TargetableEntity | null = null;
    let bestScore = Infinity;

    const candidates: TargetableEntity[] = [...this.pursuers, ...this.bountyBlimps];
    for (const target of candidates) {
      if (!target.alive) continue;
      _v1.subVectors(target.position, this.playerPos);
      const dist = _v1.length();
      if (dist > 420 || dist < 12) continue;
      _v1.divideScalar(dist);
      const dot = _v1.dot(_forward);
      if (dot < 0.72) continue; // within ~44 deg forward cone
      const score = dist * (1.25 - dot);
      if (score < bestScore) {
        bestScore = score;
        best = target;
      }
    }
    return best;
  }

  private stepWeapons(_dt: number): void {
    const firing = this.keys.has('Space') || this.mouseLeftDown;
    if (firing && this.cannonTimer <= 0) {
      this.firePlayerCannon();
    }
  }

  private firePlayerCannon(): void {
    const spec = AIRCRAFT_MAP[this.aircraftId];
    this.cannonTimer = spec.cannonCooldown;

    _euler.set(this.playerPitch, this.playerHeading, this.playerRoll, 'YXZ');
    _quat.setFromEuler(_euler);
    _forward.set(0, 0, -1).applyQuaternion(_quat);

    const boltSpeed = this.playerSpeed + 265;
    for (const offset of this.playerRig.muzzleOffsets) {
      const mesh = new THREE.Mesh(this.playerBoltGeo, this.playerBoltMat);
      _v1.copy(offset).applyQuaternion(_quat).add(this.playerPos);
      mesh.position.copy(_v1);
      mesh.quaternion.copy(_quat);
      this.scene.add(mesh);

      this.projectiles.push({
        mesh,
        position: mesh.position,
        velocity: _forward.clone().multiplyScalar(boltSpeed),
        fromPlayer: true,
        isMissile: false,
        damage: spec.cannonDamage,
        life: 1.45,
        target: null,
      });
    }

    this.shakeIntensity = Math.min(0.4, this.shakeIntensity + 0.08);
    this.audio.playCannon(spec.engineType === 'jet');

    // Firing weapons over Downtown attracts LSPD Air Patrol!
    if (
      this.wantedLevel === 0 &&
      this.playerPos.x > -75 &&
      this.playerPos.x < 265 &&
      this.playerPos.z > -200 &&
      this.playerPos.z < 185
    ) {
      this.escalateWanted(1, 'WEAPONS DISCHARGE OVER DOWNTOWN');
    }
  }

  private firePlayerMissile(): void {
    if (!this.started || this.wasted) return;
    const spec = AIRCRAFT_MAP[this.aircraftId];
    if (!spec.hasMissiles) {
      this.showBanner('NO MISSILES EQUIPPED', 'Switch to Mallard (2), Hydra-X (3), or Hauler (4)', 'cyan', 2.0);
      return;
    }
    if (this.missileTimer > 0) return;

    this.missileTimer = spec.missileCooldown;
    const target = this.findLockTarget();

    _euler.set(this.playerPitch, this.playerHeading, this.playerRoll, 'YXZ');
    _quat.setFromEuler(_euler);
    _forward.set(0, 0, -1).applyQuaternion(_quat);

    const mesh = new THREE.Mesh(this.missileGeo, this.missileMat);
    mesh.position.copy(this.playerPos).addScaledVector(_forward, 4.5);
    mesh.quaternion.copy(_quat);
    this.scene.add(mesh);

    this.projectiles.push({
      mesh,
      position: mesh.position,
      velocity: _forward.clone().multiplyScalar(this.playerSpeed + 195),
      fromPlayer: true,
      isMissile: true,
      damage: 115,
      life: 3.4,
      target,
    });

    this.shakeIntensity = Math.min(0.8, this.shakeIntensity + 0.25);
    this.audio.playMissile();
  }

  private stepProjectiles(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;

      if (p.isMissile) {
        if (p.target && p.target.alive) {
          _v1.subVectors(p.target.position, p.position).normalize();
          const speed = p.velocity.length();
          _v2.copy(p.velocity).normalize().lerp(_v1, Math.min(1, dt * 6.5)).normalize();
          p.velocity.copy(_v2).multiplyScalar(speed);
          _lookMat.lookAt(p.position, _v3.copy(p.position).add(p.velocity), _up.set(0, 1, 0));
          p.mesh.quaternion.setFromRotationMatrix(_lookMat);
        }
        this.spawnParticle(p.position, _v2.set(0, 0, 0), 0xfdba74, 0.35, 0.55, 1.8);
      }

      p.position.addScaledVector(p.velocity, dt);

      let hit = false;

      if (p.fromPlayer) {
        // Check hits against pursuers
        for (let j = this.pursuers.length - 1; j >= 0; j--) {
          const enemy = this.pursuers[j];
          if (!enemy.alive) continue;
          if (p.position.distanceTo(enemy.position) < enemy.radius + (p.isMissile ? 5.5 : 2.8)) {
            enemy.health -= p.damage;
            this.spawnExplosion(p.position, 0xfb923c, 5, 1.8);
            hit = true;
            if (enemy.health <= 0) {
              this.destroyPursuer(j);
            }
            break;
          }
        }

        // Check hits against bounty blimps
        if (!hit) {
          for (let j = this.bountyBlimps.length - 1; j >= 0; j--) {
            const blimp = this.bountyBlimps[j];
            if (!blimp.alive) continue;
            if (p.position.distanceTo(blimp.position) < blimp.radius + (p.isMissile ? 6.0 : 3.2)) {
              blimp.health -= p.damage;
              this.spawnExplosion(p.position, 0xfacc15, 6, 2.2);
              hit = true;
              if (blimp.health <= 0) {
                this.destroyBlimp(j);
              }
              break;
            }
          }
        }
      } else {
        // Enemy tracer hitting player
        if (p.position.distanceTo(this.playerPos) < 4.5) {
          this.damagePlayer(p.damage);
          this.spawnExplosion(p.position, 0xef4444, 5, 1.6);
          hit = true;
        }
      }

      if (hit || p.life <= 0 || p.position.y < 0) {
        this.scene.remove(p.mesh);
        this.projectiles.splice(i, 1);
      }
    }
  }

  // -------------------- Wanted Level & Aerial Pursuit AI --------------------

  private escalateWanted(targetLevel: number, reason: string): void {
    const clamped = Math.max(1, Math.min(5, targetLevel));
    const increased = clamped > this.wantedLevel;
    this.wantedLevel = Math.max(this.wantedLevel, clamped);
    this.evading = false;
    this.evadeTimer = 0;

    if (increased) {
      this.audio.playChime('wanted');
      this.showBanner(`WANTED LEVEL ${this.wantedLevel} ★`, reason, 'red', 3.0);
    }
  }

  private desiredPursuerComposition(level: number): { choppers: number; jets: number } {
    if (level <= 0) return { choppers: 0, jets: 0 };
    if (level === 1) return { choppers: 1, jets: 0 };
    if (level === 2) return { choppers: 2, jets: 0 };
    if (level === 3) return { choppers: 2, jets: 1 };
    if (level === 4) return { choppers: 2, jets: 2 };
    return { choppers: 2, jets: 3 };
  }

  private spawnPursuer(kind: 'chopper' | 'jet'): void {
    const angle = Math.random() * Math.PI * 2;
    const dist = kind === 'jet' ? 240 : 195;
    const spawnX = this.playerPos.x + Math.cos(angle) * dist;
    const spawnZ = this.playerPos.z + Math.sin(angle) * dist;
    const spawnY = Math.max(55, this.playerPos.y + (kind === 'jet' ? 28 : 14));

    if (kind === 'chopper') {
      const rig = buildPoliceChopper();
      rig.group.position.set(spawnX, spawnY, spawnZ);
      this.scene.add(rig.group);
      this.pursuers.push({
        id: this.nextEntityId++,
        name: 'LSPD Air Chopper',
        kind: 'chopper',
        position: rig.group.position,
        radius: 6.2,
        health: 75,
        alive: true,
        heading: 0,
        pitch: 0,
        speed: 66,
        fireCooldown: 1.8 + Math.random(),
        orbitSign: Math.random() > 0.5 ? 1 : -1,
        chopperRig: rig,
        root: rig.group,
      });
    } else {
      const rig = buildInterceptorJet();
      rig.group.position.set(spawnX, spawnY, spawnZ);
      this.scene.add(rig.group);
      this.pursuers.push({
        id: this.nextEntityId++,
        name: 'Fort Solara Interceptor',
        kind: 'jet',
        position: rig.group.position,
        radius: 5.8,
        health: 95,
        alive: true,
        heading: 0,
        pitch: 0,
        speed: 96,
        fireCooldown: 1.5 + Math.random(),
        orbitSign: Math.random() > 0.5 ? 1 : -1,
        jetRig: rig,
        root: rig.group,
      });
    }
  }

  private destroyPursuer(index: number): void {
    const enemy = this.pursuers[index];
    enemy.alive = false;
    this.spawnExplosion(enemy.position, 0xf97316, 16, 3.8);
    this.spawnExplosion(enemy.position, 0xfef08a, 8, 2.4);
    this.audio.playExplosion(false);
    this.scene.remove(enemy.root);
    this.pursuers.splice(index, 1);

    this.pursuersDestroyed++;
    const bounty = enemy.kind === 'jet' ? 750 : 450;
    this.cash += bounty;
    this.score += bounty;

    const nextStars = Math.min(5, Math.max(this.wantedLevel + 1, enemy.kind === 'jet' ? 4 : 2));
    this.escalateWanted(nextStars, `DOWNED ${enemy.name.toUpperCase()} · +$${bounty}`);
  }

  private clearPursuers(): void {
    for (const p of this.pursuers) {
      this.scene.remove(p.root);
    }
    this.pursuers = [];
  }

  private stepWantedAndPursuers(dt: number): void {
    // 1. Fort Solara Restricted Airspace Check -> Instant 3-Star Wanted Level!
    const inRestricted = isInRestrictedAirspace(this.playerPos.x, this.playerPos.z);
    if (this.restrictedCooldown > 0) this.restrictedCooldown -= dt;
    if (inRestricted && this.restrictedCooldown <= 0) {
      this.restrictedCooldown = 6.0;
      this.escalateWanted(Math.max(3, this.wantedLevel), 'RESTRICTED AIRSPACE — FORT SOLARA');
    }

    // 2. Low-altitude reckless buzzing through Downtown triggers 1-Star Police Alert
    const inDowntown =
      this.playerPos.x > -45 &&
      this.playerPos.x < 235 &&
      this.playerPos.z > -165 &&
      this.playerPos.z < 145;
    if (inDowntown && this.playerPos.y < 42 && this.playerSpeed > 78) {
      this.recklessTimer += dt;
      if (this.recklessTimer > 3.2 && this.wantedLevel === 0) {
        this.recklessTimer = 0;
        this.escalateWanted(1, 'RECKLESS LOW-ALTITUDE FLYING');
      }
    } else {
      this.recklessTimer = Math.max(0, this.recklessTimer - dt * 0.6);
    }

    // 3. Maintain active pursuer fleet for current wanted level
    const desired = this.desiredPursuerComposition(this.wantedLevel);
    let currentChoppers = 0;
    let currentJets = 0;
    for (const p of this.pursuers) {
      if (p.kind === 'chopper') currentChoppers++;
      else currentJets++;
    }

    if (!this.evading) {
      if (currentChoppers < desired.choppers) this.spawnPursuer('chopper');
      if (currentJets < desired.jets) this.spawnPursuer('jet');
    }

    // 4. Update each pursuer AI
    let closestDist = Infinity;
    for (const p of this.pursuers) {
      _v1.subVectors(this.playerPos, p.position);
      const dist = _v1.length();
      if (dist < closestDist) closestDist = dist;

      // Target offset so multiple pursuers don't stack on top of each other
      const leadOffset = p.kind === 'chopper' ? 52 : 70;
      _v2.copy(this.playerPos);
      _v2.x += Math.cos(this.elapsed * 0.7 + p.id * 1.9) * leadOffset * p.orbitSign;
      _v2.z += Math.sin(this.elapsed * 0.7 + p.id * 1.9) * leadOffset * p.orbitSign;
      _v2.y = Math.max(getTerrainHeight(p.position.x, p.position.z) + 22, this.playerPos.y + (p.kind === 'chopper' ? 6 : 12));

      _v3.subVectors(_v2, p.position);
      const desiredHeading = Math.atan2(-_v3.x, -_v3.z);
      let dHeading = desiredHeading - p.heading;
      while (dHeading > Math.PI) dHeading -= Math.PI * 2;
      while (dHeading < -Math.PI) dHeading += Math.PI * 2;

      const turnRate = p.kind === 'chopper' ? 2.4 : 1.9;
      p.heading += Math.sign(dHeading) * Math.min(Math.abs(dHeading), turnRate * dt);

      const horizDist = Math.max(1, Math.hypot(_v3.x, _v3.z));
      const desiredPitch = THREE.MathUtils.clamp(Math.atan2(_v3.y, horizDist), -0.45, 0.45);
      p.pitch = THREE.MathUtils.damp(p.pitch, desiredPitch, 3.0, dt);

      const targetSpeed =
        p.kind === 'chopper'
          ? Math.min(78 + this.wantedLevel * 4, Math.max(42, dist * 0.65))
          : 92 + this.wantedLevel * 8;
      p.speed = THREE.MathUtils.damp(p.speed, targetSpeed, 2.2, dt);

      _euler.set(p.pitch, p.heading, THREE.MathUtils.clamp(-dHeading * 0.65, -0.7, 0.7), 'YXZ');
      _quat.setFromEuler(_euler);
      _forward.set(0, 0, -1).applyQuaternion(_quat);

      p.position.addScaledVector(_forward, p.speed * dt);
      const floorY = Math.max(14, getTerrainHeight(p.position.x, p.position.z) + 14);
      if (p.position.y < floorY) p.position.y = floorY;

      p.root.quaternion.copy(_quat);

      // Animate rotors & flashing red/blue police strobes!
      if (p.chopperRig) {
        p.chopperRig.mainRotor.rotation.y += dt * 26;
        p.chopperRig.tailRotor.rotation.x += dt * 32;
        const flash = Math.floor(this.elapsed * 9) % 2 === 0;
        (p.chopperRig.redBeacon.material as THREE.MeshStandardMaterial).emissiveIntensity = flash ? 4.2 : 0.2;
        (p.chopperRig.blueBeacon.material as THREE.MeshStandardMaterial).emissiveIntensity = flash ? 0.2 : 4.2;
      } else if (p.jetRig) {
        const s = 0.85 + Math.sin(this.elapsed * 32 + p.id) * 0.2;
        p.jetRig.afterburner.scale.set(1, s, 1);
      }

      // Enemy firing logic when within range & aimed reasonably close to player
      p.fireCooldown -= dt;
      if (p.fireCooldown <= 0 && dist < 215 && dist > 28) {
        _v4.subVectors(this.playerPos, p.position).normalize();
        if (_v4.dot(_forward) > 0.72) {
          p.fireCooldown = p.kind === 'jet' ? 1.15 : 1.75;
          const bolt = new THREE.Mesh(this.enemyBoltGeo, this.enemyBoltMat);
          bolt.position.copy(p.position).addScaledVector(_v4, 4);
          _lookMat.lookAt(bolt.position, this.playerPos, _up.set(0, 1, 0));
          bolt.quaternion.setFromRotationMatrix(_lookMat);
          this.scene.add(bolt);

          // Add slight inaccuracy so skilled banking dodges bursts cleanly!
          _v4.x += (Math.random() - 0.5) * 0.08;
          _v4.y += (Math.random() - 0.5) * 0.08;
          _v4.z += (Math.random() - 0.5) * 0.08;
          _v4.normalize();

          this.projectiles.push({
            mesh: bolt,
            position: bolt.position,
            velocity: _v4.clone().multiplyScalar(220),
            fromPlayer: false,
            isMissile: false,
            damage: p.kind === 'jet' ? 11 : 7,
            life: 1.5,
            target: null,
          });
        }
      }
    }

    // 5. Classic GTA Evading / Cooldown System
    if (this.wantedLevel > 0) {
      if (!inRestricted && (closestDist > 265 || this.pursuers.length === 0)) {
        this.evading = true;
        this.evadeTimer += dt;
        if (this.evadeTimer >= 10.5) {
          const bonus = this.wantedLevel * 350;
          this.cash += bonus;
          this.score += bonus;
          this.wantedLevel = 0;
          this.evading = false;
          this.evadeTimer = 0;
          this.clearPursuers();
          this.audio.playChime('mission');
          this.showBanner('PURSUIT EVADED', `Heat Cleared · +$${bonus}`, 'green', 3.2);
        }
      } else {
        this.evading = false;
        this.evadeTimer = Math.max(0, this.evadeTimer - dt * 1.8);
      }
    }
  }

  // -------------------- Missions --------------------

  private spawnDropBeacon(pos: THREE.Vector3, colorHex: number): void {
    if (this.dropBeacon) {
      this.scene.remove(this.dropBeacon);
    }
    this.dropTargetPos.copy(pos);

    const beacon = new THREE.Group();
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(8.5, 11.5, 130, 18, 1, true),
      new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.22,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    beam.position.y = 45;
    beacon.add(beam);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(13, 1.1, 10, 28),
      new THREE.MeshStandardMaterial({
        color: colorHex,
        emissive: colorHex,
        emissiveIntensity: 1.8,
      }),
    );
    ring.rotation.x = Math.PI / 2;
    beacon.add(ring);

    beacon.position.copy(pos);
    this.scene.add(beacon);
    this.dropBeacon = beacon;
  }

  private clearMissionObjects(): void {
    for (const r of this.stuntRings) {
      this.scene.remove(r.mesh);
    }
    this.stuntRings = [];
    if (this.dropBeacon) {
      this.scene.remove(this.dropBeacon);
      this.dropBeacon = null;
    }
    for (const b of this.bountyBlimps) {
      this.scene.remove(b.root);
    }
    this.bountyBlimps = [];
  }

  private destroyBlimp(index: number): void {
    const blimp = this.bountyBlimps[index];
    blimp.alive = false;
    this.spawnExplosion(blimp.position, 0xf97316, 22, 5.2);
    this.spawnExplosion(blimp.position, 0xfef08a, 12, 3.6);
    this.audio.playExplosion(true);
    this.scene.remove(blimp.root);
    this.bountyBlimps.splice(index, 1);

    this.missionProgress++;
    this.cash += 1000;
    this.score += 500;
    this.missionCashEarned += 1000;
    this.missionRpEarned += 500;

    if (this.bountyBlimps.length === 0) {
      const bonusCash = 2500;
      const bonusRp = 1500;
      const timeLeft = this.missionTimeLeft !== null ? Math.max(0, Math.ceil(this.missionTimeLeft)) : null;
      this.cash += bonusCash;
      this.score += bonusRp;
      this.missionCashEarned += bonusCash;
      this.missionRpEarned += bonusRp;
      this.audio.playChime('mission');
      this.sayPartnerLine(MAYA_QUIPS.missionPass, 5.0);
      this.missionResult = {
        id: ++this.missionResultId,
        outcome: 'passed',
        missionType: 'sky_bounty',
        missionLabel: 'Sky Bounty',
        reason: 'All 3 Smuggler Blimps intercepted over Solara Bay',
        cashEarned: this.missionCashEarned,
        rpGained: this.missionRpEarned,
        bonusNote: 'AIRSPACE CLEARED',
        progressText: `${this.missionTotal} / ${this.missionTotal} BLIMPS DESTROYED`,
        timeRemaining: timeLeft,
      };
      this.activeBanner = null;
      this.clearMissionObjects();
      this.missionType = 'freeroam';
      this.missionTimeLeft = null;
      this.emitHud();
    } else {
      this.audio.playChime('ring');
      this.showBanner('TARGET DESTROYED', `${this.bountyBlimps.length} Smuggler Blimps remaining · +$1,000`, 'gold', 2.4);
    }
  }

  private stepMissions(dt: number): void {
    if (this.missionType === 'freeroam') return;

    if (this.missionTimeLeft !== null) {
      this.missionTimeLeft -= dt;
      if (this.missionTimeLeft <= 0) {
        const failedType = this.missionType;
        const mLabel =
          failedType === 'stunt_rings'
            ? 'Stunt Ring Circuit'
            : failedType === 'smuggler_drop'
              ? 'Smuggler Air-Drop'
              : 'Sky Bounty';
        const unitLabel =
          failedType === 'stunt_rings'
            ? 'GATES'
            : failedType === 'smuggler_drop'
              ? 'STAGES'
              : 'BLIMPS';
        this.audio.playChime('wasted');
        this.missionResult = {
          id: ++this.missionResultId,
          outcome: 'failed',
          missionType: failedType,
          missionLabel: mLabel,
          reason: 'Out of time — contract window closed',
          cashEarned: this.missionCashEarned,
          rpGained: this.missionRpEarned,
          progressText: `${this.missionProgress} / ${this.missionTotal} ${unitLabel}`,
          timeRemaining: 0,
        };
        this.activeBanner = null;
        this.clearMissionObjects();
        this.missionType = 'freeroam';
        this.missionTimeLeft = null;
        this.emitHud();
        return;
      }
    }

    if (this.missionType === 'stunt_rings') {
      const ring = this.stuntRings[this.currentRingIndex];
      if (!ring) return;

      ring.mesh.rotation.z += dt * 1.4;
      if (this.playerPos.distanceTo(ring.position) < ring.radius) {
        ring.cleared = true;
        this.scene.remove(ring.mesh);
        this.currentRingIndex++;
        this.missionProgress = this.currentRingIndex;
        this.stuntsCompleted++;
        this.cash += 350;
        this.score += 250;
        this.missionCashEarned += 350;
        this.missionRpEarned += 250;
        if (this.missionTimeLeft !== null) this.missionTimeLeft += 8;

        if (this.currentRingIndex >= this.stuntRings.length) {
          const bonusCash = 3000;
          const bonusRp = 1500;
          const timeLeft = this.missionTimeLeft !== null ? Math.max(0, Math.ceil(this.missionTimeLeft)) : null;
          this.cash += bonusCash;
          this.score += bonusRp;
          this.missionCashEarned += bonusCash;
          this.missionRpEarned += bonusRp;
          this.audio.playChime('mission');
          this.sayPartnerLine(MAYA_QUIPS.missionPass, 5.0);
          this.missionResult = {
            id: ++this.missionResultId,
            outcome: 'passed',
            missionType: 'stunt_rings',
            missionLabel: 'Stunt Ring Circuit',
            reason: 'All 8 golden gates & bridge run cleared',
            cashEarned: this.missionCashEarned,
            rpGained: this.missionRpEarned,
            bonusNote: 'PERFECT CIRCUIT',
            progressText: `${this.stuntRings.length} / ${this.stuntRings.length} GATES CLEARED`,
            timeRemaining: timeLeft,
          };
          this.activeBanner = null;
          this.clearMissionObjects();
          this.missionType = 'freeroam';
          this.missionTimeLeft = null;
          this.emitHud();
        } else {
          this.audio.playChime('ring');
          this.showBanner(`GATE ${this.currentRingIndex}/${this.stuntRings.length}`, '+$350 · +8s Bonus Time', 'gold', 1.8);
          // Reveal next 2 rings
          for (let i = this.currentRingIndex; i < Math.min(this.stuntRings.length, this.currentRingIndex + 2); i++) {
            this.stuntRings[i].mesh.visible = true;
          }
        }
      }
      return;
    }

    if (this.missionType === 'smuggler_drop') {
      if (this.dropBeacon) {
        this.dropBeacon.rotation.y += dt * 1.5;
      }
      const horizDist = Math.hypot(
        this.playerPos.x - this.dropTargetPos.x,
        this.playerPos.z - this.dropTargetPos.z,
      );
      const vertDist = Math.abs(this.playerPos.y - this.dropTargetPos.y);

      if (horizDist < 22 && vertDist < 26) {
        if (this.dropPhase === 'pickup') {
          this.dropPhase = 'deliver';
          this.missionProgress = 1;
          this.score += 400;
          this.missionRpEarned += 400;
          this.audio.playChime('ring');
          // Delivery atop Solara Spire downtown helipad!
          this.spawnDropBeacon(new THREE.Vector3(98, 152, -14), 0xf59e0b);
          this.escalateWanted(2, 'CONTRABAND INTERCEPTED ON RADAR');
          this.showBanner('CARGO SECURED', 'Deliver to Downtown Solara Spire Helipad!', 'gold', 3.4);
        } else {
          const spec = AIRCRAFT_MAP[this.aircraftId];
          const payout = Math.round(2500 * spec.deliveryBonusMultiplier);
          const deliveryRp = spec.deliveryBonusMultiplier > 1 ? 2000 : 1600;
          const timeLeft = this.missionTimeLeft !== null ? Math.max(0, Math.ceil(this.missionTimeLeft)) : null;
          this.cash += payout;
          this.score += deliveryRp;
          this.missionCashEarned += payout;
          this.missionRpEarned += deliveryRp;
          this.audio.playChime('mission');
          this.sayPartnerLine(MAYA_QUIPS.missionPass, 5.0);
          this.missionResult = {
            id: ++this.missionResultId,
            outcome: 'passed',
            missionType: 'smuggler_drop',
            missionLabel: 'Smuggler Air-Drop',
            reason: 'Contraband delivered to Downtown Solara Spire',
            cashEarned: this.missionCashEarned,
            rpGained: this.missionRpEarned,
            bonusNote: spec.deliveryBonusMultiplier > 1 ? '2X HAULER BONUS' : 'CLEAN DROP',
            progressText: '2 / 2 STAGES COMPLETE',
            timeRemaining: timeLeft,
          };
          this.activeBanner = null;
          this.clearMissionObjects();
          this.missionType = 'freeroam';
          this.missionTimeLeft = null;
          this.emitHud();
        }
      }
      return;
    }

    if (this.missionType === 'sky_bounty') {
      for (const b of this.bountyBlimps) {
        if (!b.alive) continue;
        b.orbitAngle += b.orbitSpeed * dt;
        b.position.set(
          b.orbitCenter.x + Math.cos(b.orbitAngle) * b.orbitRadius,
          b.altitude + Math.sin(this.elapsed * 1.1 + b.id) * 4,
          b.orbitCenter.z + Math.sin(b.orbitAngle) * b.orbitRadius,
        );
        b.root.rotation.y = -b.orbitAngle + (b.orbitSpeed > 0 ? 0 : Math.PI);
      }
    }
  }

  // -------------------- Free-Roam GTA Stunt Bonuses --------------------

  private stepFreeRoamStunts(dt: number): void {
    if (this.bridgeStuntCooldown > 0) this.bridgeStuntCooldown -= dt;
    if (this.knifeStuntCooldown > 0) this.knifeStuntCooldown -= dt;
    if (this.waveStuntCooldown > 0) this.waveStuntCooldown -= dt;
    if (this.towerBuzzCooldown > 0) this.towerBuzzCooldown -= dt;

    const px = this.playerPos.x;
    const py = this.playerPos.y;
    const pz = this.playerPos.z;

    // 1. Under the Bridge Stunt!
    const bc = this.world.bridgeCenter;
    if (
      this.bridgeStuntCooldown <= 0 &&
      py > 2 &&
      py < 24 &&
      Math.abs(px - bc.x) < 16 &&
      Math.abs(pz - bc.z) < 48
    ) {
      this.bridgeStuntCooldown = 14;
      this.stuntsCompleted++;
      this.cash += 500;
      this.score += 500;
      this.audio.playChime('ring');
      this.showBanner('STUNT BONUS: UNDER THE BRIDGE', '+$500', 'gold', 2.8);
      this.sayPartnerLine(MAYA_QUIPS.bridgeStunt, 4.0);
    }

    // 2. Knife Flight between Downtown Skyscrapers!
    const inDowntown = px > -35 && px < 225 && pz > -155 && pz < 135;
    if (inDowntown && py < 95 && Math.abs(this.playerRoll) > 0.92) {
      this.knifeFlightAccum += dt;
      if (this.knifeFlightAccum > 1.3 && this.knifeStuntCooldown <= 0) {
        this.knifeFlightAccum = 0;
        this.knifeStuntCooldown = 14;
        this.stuntsCompleted++;
        this.cash += 350;
        this.score += 350;
        this.audio.playChime('ring');
        this.showBanner('STUNT BONUS: KNIFE FLIGHT', 'Downtown Skyline Roll · +$350', 'gold', 2.6);
        this.sayPartnerLine(MAYA_QUIPS.knifeStunt, 3.8);
      }
    } else {
      this.knifeFlightAccum = Math.max(0, this.knifeFlightAccum - dt);
    }

    // 3. Wave Skimmer over Open Ocean!
    const groundY = getTerrainHeight(px, pz);
    if (groundY < -1.5 && py < 9.5 && this.playerSpeed > 65) {
      this.waveSkimAccum += dt;
      if (this.waveSkimAccum > 1.5 && this.waveStuntCooldown <= 0) {
        this.waveSkimAccum = 0;
        this.waveStuntCooldown = 12;
        this.stuntsCompleted++;
        this.cash += 250;
        this.score += 250;
        this.audio.playChime('ring');
        this.showBanner('STUNT BONUS: WAVE SKIMMER', 'Low-Altitude Coastal Run · +$250', 'cyan', 2.5);
        this.sayPartnerLine(MAYA_QUIPS.waveStunt, 3.8);
      }
    } else {
      this.waveSkimAccum = Math.max(0, this.waveSkimAccum - dt * 1.4);
    }

    // 4. Tower Buzz!
    if (this.towerBuzzCooldown <= 0) {
      for (const tp of this.world.towerBuzzPoints) {
        if (this.playerPos.distanceTo(tp.position) < 26) {
          this.towerBuzzCooldown = 14;
          this.stuntsCompleted++;
          this.cash += 300;
          this.score += 300;
          this.audio.playChime('ring');
          this.showBanner(`STUNT BONUS: ${tp.label}`, '+$300', 'gold', 2.5);
          break;
        }
      }
    }
  }

  // -------------------- Camera, Shadows & Particles --------------------

  private updateCamera(dt: number): void {
    const spec = AIRCRAFT_MAP[this.aircraftId];
    _euler.set(this.playerPitch, this.playerHeading, this.playerRoll * 0.45, 'YXZ');
    _quat.setFromEuler(_euler);
    _forward.set(0, 0, -1).applyQuaternion(_quat);
    _up.set(0, 1, 0).applyQuaternion(_quat);

    // Dynamic FOV widening with airspeed/afterburner
    const speedNorm = THREE.MathUtils.clamp((this.playerSpeed - spec.minSpeed) / (spec.boostSpeed - spec.minSpeed), 0, 1);
    const targetFov = this.cameraMode === 'cockpit' ? 68 + speedNorm * 12 : 58 + speedNorm * 16;
    this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 4.5, dt);
    this.camera.updateProjectionMatrix();

    if (this.cameraMode === 'cockpit') {
      _euler.set(this.playerPitch, this.playerHeading, this.playerRoll, 'YXZ');
      _quat.setFromEuler(_euler);
      _forward.set(0, 0, -1).applyQuaternion(_quat);
      _up.set(0, 1, 0).applyQuaternion(_quat);
      this.camera.position.copy(this.playerPos).addScaledVector(_up, 1.35).addScaledVector(_forward, 1.6);
      this.camera.quaternion.copy(_quat);
      this.playerRig.group.visible = false;
      return;
    }

    this.playerRig.group.visible = true;
    const followDist = this.cameraMode === 'action' ? 14.5 : 21.5;
    const followUp = this.cameraMode === 'action' ? 4.4 : 6.4;

    _v1
      .copy(this.playerPos)
      .addScaledVector(_forward, -followDist)
      .addScaledVector(_up, followUp);

    // Prevent camera dipping underwater or underground
    const minCamY = Math.max(2.5, getTerrainHeight(_v1.x, _v1.z) + 2.5);
    if (_v1.y < minCamY) _v1.y = minCamY;

    const dampLambda = this.cameraMode === 'action' ? 11.5 : 8.5;
    this.camPos.x = THREE.MathUtils.damp(this.camPos.x, _v1.x, dampLambda, dt);
    this.camPos.y = THREE.MathUtils.damp(this.camPos.y, _v1.y, dampLambda, dt);
    this.camPos.z = THREE.MathUtils.damp(this.camPos.z, _v1.z, dampLambda, dt);

    _v2.copy(this.playerPos).addScaledVector(_forward, 26);
    this.camLook.x = THREE.MathUtils.damp(this.camLook.x, _v2.x, 12, dt);
    this.camLook.y = THREE.MathUtils.damp(this.camLook.y, _v2.y, 12, dt);
    this.camLook.z = THREE.MathUtils.damp(this.camLook.z, _v2.z, 12, dt);

    this.camera.position.copy(this.camPos);

    if (this.shakeIntensity > 0.01) {
      this.camera.position.x += (Math.random() - 0.5) * this.shakeIntensity;
      this.camera.position.y += (Math.random() - 0.5) * this.shakeIntensity;
      this.shakeIntensity = THREE.MathUtils.damp(this.shakeIntensity, 0, 7.5, dt);
    }

    this.camera.lookAt(this.camLook);
  }

  private updateContactShadow(): void {
    const surfaceY = Math.max(0.2, getTerrainHeight(this.playerPos.x, this.playerPos.z) + 0.15);
    const agl = Math.max(0, this.playerPos.y - surfaceY);
    if (agl > 55) {
      this.contactShadow.visible = false;
      return;
    }
    this.contactShadow.visible = true;
    this.contactShadow.position.set(this.playerPos.x, surfaceY, this.playerPos.z);
    const scale = 1.0 + agl * 0.05;
    this.contactShadow.scale.set(scale, scale, 1);
    (this.contactShadow.material as THREE.MeshBasicMaterial).opacity = THREE.MathUtils.clamp(
      0.5 * (1 - agl / 55),
      0,
      0.5,
    );
  }

  private spawnParticle(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    colorHex: number,
    maxAge: number,
    startScale: number,
    endScale: number,
  ): void {
    if (this.particles.length > 140) {
      const oldest = this.particles.shift()!;
      this.scene.remove(oldest.mesh);
      (oldest.mesh.material as THREE.Material).dispose();
    }

    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.particleGeo, mat);
    mesh.position.copy(pos);
    mesh.scale.setScalar(startScale);
    this.scene.add(mesh);

    this.particles.push({
      mesh,
      velocity: vel.clone(),
      age: 0,
      maxAge,
      startScale,
      endScale,
    });
  }

  private spawnExplosion(pos: THREE.Vector3, colorHex: number, count: number, spreadScale: number): void {
    for (let i = 0; i < count; i++) {
      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * 26 * spreadScale,
        (Math.random() - 0.3) * 22 * spreadScale,
        (Math.random() - 0.5) * 26 * spreadScale,
      );
      this.spawnParticle(
        pos,
        vel,
        i % 3 === 0 ? 0xfef08a : colorHex,
        0.45 + Math.random() * 0.45,
        0.8 * spreadScale,
        2.6 * spreadScale,
      );
    }
  }

  private updateParticles(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.age += dt;
      if (pt.age >= pt.maxAge) {
        this.scene.remove(pt.mesh);
        (pt.mesh.material as THREE.Material).dispose();
        this.particles.splice(i, 1);
        continue;
      }
      const t = pt.age / pt.maxAge;
      pt.mesh.position.addScaledVector(pt.velocity, dt);
      pt.velocity.multiplyScalar(Math.max(0, 1 - dt * 2.5));
      const sc = THREE.MathUtils.lerp(pt.startScale, pt.endScale, t);
      pt.mesh.scale.setScalar(sc);
      (pt.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.78;
    }
  }

  // -------------------- HUD Snapshot --------------------

  private emitHud(): void {
    const spec = AIRCRAFT_MAP[this.aircraftId];

    // Expire transient banner & Maya subtitle cleanly
    if (this.activeBanner && this.elapsed > this.activeBanner.expiresAt) {
      this.activeBanner = null;
    }
    if (this.partnerSubtitle && this.elapsed > this.partnerSubtitleUntil) {
      this.partnerSubtitle = null;
    }

    // Lock-on target screen projection for HUD reticle
    let lockedTargetName: string | null = null;
    let lockedScreenPos: { x: number; y: number } | null = null;
    if (this.started && !this.wasted && spec.hasMissiles) {
      const locked = this.findLockTarget();
      if (locked) {
        _v1.copy(locked.position).project(this.camera);
        if (_v1.z > -1 && _v1.z < 1) {
          lockedTargetName = locked.name;
          lockedScreenPos = {
            x: (_v1.x * 0.5 + 0.5) * 100,
            y: (-_v1.y * 0.5 + 0.5) * 100,
          };
        }
      }
    }

    // Build radar blips
    const blips: RadarBlip[] = [];
    for (const p of this.pursuers) {
      blips.push({
        x: p.position.x,
        z: p.position.z,
        heading: p.heading,
        kind: p.kind === 'chopper' ? 'police_chopper' : 'police_jet',
      });
    }
    for (const gate of this.world.jammerGates) {
      blips.push({ x: gate.position.x, z: gate.position.z, kind: 'spray' });
    }
    if (this.missionType === 'stunt_rings') {
      const ring = this.stuntRings[this.currentRingIndex];
      if (ring) blips.push({ x: ring.position.x, z: ring.position.z, kind: 'ring' });
    } else if (this.missionType === 'smuggler_drop') {
      blips.push({ x: this.dropTargetPos.x, z: this.dropTargetPos.z, kind: 'objective' });
    } else if (this.missionType === 'sky_bounty') {
      for (const b of this.bountyBlimps) {
        if (b.alive) blips.push({ x: b.position.x, z: b.position.z, kind: 'bounty' });
      }
    }

    // Mission objective summary
    let missionLabel = 'Free Roam';
    let objectiveText = 'Explore Solara Bay · Press M to launch a mission';
    let distanceToTarget: number | null = null;

    if (this.missionType === 'stunt_rings') {
      missionLabel = 'Stunt Ring Circuit';
      const ring = this.stuntRings[this.currentRingIndex];
      distanceToTarget = ring ? Math.round(this.playerPos.distanceTo(ring.position)) : null;
      objectiveText = `Fly through Golden Ring ${this.currentRingIndex + 1} of ${this.missionTotal}`;
    } else if (this.missionType === 'smuggler_drop') {
      missionLabel = 'Smuggler Air-Drop';
      distanceToTarget = Math.round(this.playerPos.distanceTo(this.dropTargetPos));
      objectiveText =
        this.dropPhase === 'pickup'
          ? 'Fly through the green Cargo Beacon at Industrial Port'
          : 'Deliver cargo to the amber Drop Zone atop Solara Spire';
    } else if (this.missionType === 'sky_bounty') {
      missionLabel = 'Sky Bounty';
      const nearest = this.bountyBlimps[0];
      distanceToTarget = nearest ? Math.round(this.playerPos.distanceTo(nearest.position)) : null;
      objectiveText = `Shoot down Smuggler Blimps (${this.missionProgress}/${this.missionTotal})`;
    }

    const headingDeg = ((Math.round((-this.playerHeading * 180) / Math.PI) % 360) + 360) % 360;

    this.onHudUpdate({
      started: this.started,
      phase: this.phase,
      wasted: this.wasted,
      wastedReason: this.wastedReason,
      aircraftId: this.aircraftId,
      aircraftName: spec.name,
      isStolenPlane: this.isStolenPlane,
      takeoffProgress: this.takeoffProgress,
      partnerBond: this.partnerBond,
      partnerSubtitle: this.partnerSubtitle,
      cash: this.cash,
      score: this.score,
      wantedLevel: this.wantedLevel,
      evading: this.evading,
      evadeProgress: Math.min(1, this.evadeTimer / 10.5),
      inRestrictedZone: isInRestrictedAirspace(this.playerPos.x, this.playerPos.z),
      health: Math.round(this.playerHealth),
      maxHealth: spec.maxHealth,
      boost: Math.round(this.playerBoost),
      speedKnots: Math.round(this.playerSpeed * 2.15),
      altitudeFt: Math.max(0, Math.round(this.playerPos.y * 3.28)),
      headingDeg,
      pitchDeg: Math.round((this.playerPitch * 180) / Math.PI),
      rollDeg: Math.round((this.playerRoll * 180) / Math.PI),
      missileReady: spec.hasMissiles && this.missileTimer <= 0,
      missileCooldownRatio: spec.hasMissiles ? Math.max(0, 1 - this.missileTimer / spec.missileCooldown) : 0,
      lockedTargetName,
      lockedScreenPos,
      cameraMode: this.cameraMode,
      timeOfDay: this.timeOfDay,
      weatherMode: this.weatherMode,
      weatherCondition: this.weatherCondition,
      weatherLabel: WEATHER_PROFILES[this.weatherCondition].label,
      cloudDensity: this.cloudDensity,
      rainIntensity: this.rainIntensity,
      visibilityMeters: Math.round(
        THREE.MathUtils.lerp(2400, 620, THREE.MathUtils.clamp((this.fogMultiplier - 1) / 1.4, 0, 1)),
      ),
      radio: {
        ...this.radio.getStation(),
        switchSeq: this.radioSwitchSeq,
      },
      mission: {
        instanceId: this.missionInstanceId,
        type: this.missionType,
        label: missionLabel,
        objectiveText,
        progress: this.missionProgress,
        total: this.missionTotal,
        timeRemaining: this.missionTimeLeft !== null ? Math.max(0, Math.ceil(this.missionTimeLeft)) : null,
        distanceToTarget,
      },
      missionResult: this.missionResult,
      banner: this.activeBanner,
      playerX: this.playerPos.x,
      playerZ: this.playerPos.z,
      playerHeading: this.playerHeading,
      blips,
      pursuerCount: this.pursuers.length,
      stuntsCompleted: this.stuntsCompleted,
      pursuersDestroyed: this.pursuersDestroyed,
    });
  }
}
