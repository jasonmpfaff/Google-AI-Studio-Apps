import * as THREE from 'three';
import {
  buildControlTower,
  buildRadarDome,
  buildSolaraSign,
  buildSuspensionBridge,
} from './models';
import {
  createBillboardTexture,
  createBuildingBumpTexture,
  createBuildingFacadeTexture,
  createHelipadTexture,
  createRoadGridTexture,
  createRunwayTexture,
  createTerrainDetailTexture,
} from './textures';
import type { TimeOfDay, WorldObstacle } from './types';

export interface JammerGate {
  position: THREE.Vector3;
  radius: number;
  mesh: THREE.Group;
  cooldown: number;
}

export interface CloudEntry {
  group: THREE.Group;
  layer: 'high' | 'low';
  baseScale: number;
  driftSpeed: number;
}

export interface WorldRefs {
  group: THREE.Group;
  oceanMaterial: THREE.MeshStandardMaterial;
  oceanUniforms: {
    uTime: { value: number };
    uWaveAmp: { value: number };
    uSunDir: { value: THREE.Vector3 };
    uSunColor: { value: THREE.Color };
    uSunStrength: { value: number };
  };
  obstacles: WorldObstacle[];
  jammerGates: JammerGate[];
  clouds: CloudEntry[];
  bridgeCenter: THREE.Vector3;
  towerBuzzPoints: { position: THREE.Vector3; label: string }[];
  updateTheme: (tod: TimeOfDay) => void;
  updateWeatherVisuals: (tod: TimeOfDay, cloudDensity: number, rainIntensity: number) => void;
  stepVisuals: (cameraPos: THREE.Vector3, elapsed: number) => void;
}

// Fort Solara restricted military zone bounds (North-West island)
export const RESTRICTED_ZONE = {
  cx: -320,
  cz: -290,
  radius: 155,
};

// Airport runway center (South-West peninsula)
export const AIRPORT_SPAWN = {
  x: -315,
  y: 28,
  z: 335,
  heading: 0.42, // angled out toward downtown skyline & bay
};

function gaussianHill(x: number, z: number, cx: number, cz: number, rx: number, rz: number, h: number): number {
  const dx = (x - cx) / rx;
  const dz = (z - cz) / rz;
  const d2 = dx * dx + dz * dz;
  if (d2 > 5.5) return 0;
  return h * Math.exp(-d2);
}

/**
 * Shared deterministic terrain height function across Solara Bay.
 * Ocean surface sits at y = 0.
 */
export function getTerrainHeight(x: number, z: number): number {
  let h = -8.5;

  // 1. Main Downtown Solara Island (flat plateau with beach slopes)
  const downtown = gaussianHill(x, z, 95, -20, 215, 225, 16.5);
  h = Math.max(h, downtown - 7.8);

  // 2. Mount Solara Ridge (East of downtown)
  const mtMain = gaussianHill(x, z, 435, -35, 155, 185, 86);
  const mtNorth = gaussianHill(x, z, 370, -185, 105, 105, 52);
  const mtSouth = gaussianHill(x, z, 470, 120, 115, 100, 44);
  h = Math.max(h, mtMain - 9.0, mtNorth - 9.0, mtSouth - 9.0);

  // 3. Airport Peninsula (South-West flat strip)
  const airport = gaussianHill(x, z, -310, 235, 155, 165, 16.5);
  h = Math.max(h, airport - 8.2);

  // 4. Fort Solara Military Island (North-West)
  const military = gaussianHill(x, z, -320, -290, 145, 138, 17.5);
  h = Math.max(h, military - 8.0);

  // 5. Industrial Cargo Port Island (South-East)
  const port = gaussianHill(x, z, 210, 385, 165, 130, 15.5);
  h = Math.max(h, port - 8.0);

  // 6. Outer scenic coastal islets & cliffs (natural horizon framing)
  const islet1 = gaussianHill(x, z, -650, -30, 95, 115, 38) - 8.5;
  const islet2 = gaussianHill(x, z, 25, -520, 120, 85, 34) - 8.5;
  const islet3 = gaussianHill(x, z, 680, 340, 110, 105, 42) - 8.5;
  const islet4 = gaussianHill(x, z, -560, 560, 105, 95, 31) - 8.5;
  h = Math.max(h, islet1, islet2, islet3, islet4);

  // Flatten playable plateaus cleanly
  if (x > -55 && x < 245 && z > -185 && z < 155 && h > 4.2) {
    h = 4.2 + (h - 4.2) * 0.14;
  }
  if (x > -415 && x < -205 && z > 125 && z < 355 && h > 4.0) {
    h = 4.0 + (h - 4.0) * 0.08;
  }
  if (x > -410 && x < -230 && z > -375 && z < -205 && h > 4.6) {
    h = 4.6 + (h - 4.6) * 0.15;
  }
  if (x > 105 && x < 325 && z > 300 && z < 465 && h > 4.0) {
    h = 4.0 + (h - 4.0) * 0.1;
  }

  return h;
}

export function isInRestrictedAirspace(x: number, z: number): boolean {
  const dx = x - RESTRICTED_ZONE.cx;
  const dz = z - RESTRICTED_ZONE.cz;
  return dx * dx + dz * dz < RESTRICTED_ZONE.radius * RESTRICTED_ZONE.radius;
}

export function buildSolaraWorld(anisotropy: number): WorldRefs {
  const group = new THREE.Group();
  const obstacles: WorldObstacle[] = [];
  const jammerGates: JammerGate[] = [];
  const clouds: CloudEntry[] = [];

  // 1. Procedural Island Terrain Mesh with Biome Vertex Colors
  const terrainSize = 1850;
  const segments = 150;
  const terrainGeo = new THREE.PlaneGeometry(terrainSize, terrainSize, segments, segments);
  terrainGeo.rotateX(-Math.PI / 2);

  const posAttr = terrainGeo.attributes.position;
  const colors = new Float32Array(posAttr.count * 3);
  const tmpColor = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const y = getTerrainHeight(x, z);
    posAttr.setY(i, y);

    if (y < -1.2) {
      tmpColor.setHex(0x0f5a6e); // turquoise coastal shelf
    } else if (y < 2.3) {
      tmpColor.setHex(0xf3d8a0); // warm Vice City sand beach
    } else if (y < 14) {
      // Urban concrete tint in downtown/airport/port vs tropical grass
      const inCity = x > -55 && x < 245 && z > -185 && z < 155;
      const inPort = x > 105 && x < 325 && z > 300 && z < 465;
      const inAirport = x > -415 && x < -205 && z > 125 && z < 355;
      if (inCity || inPort) {
        tmpColor.setHex(0x636c78);
      } else if (inAirport) {
        tmpColor.setHex(0x6c7c60);
      } else {
        tmpColor.setHex(0x458f4e); // vibrant coastal palm grass
      }
    } else if (y < 42) {
      tmpColor.setHex(0x557b45); // sunlit hillside chaparral
    } else {
      tmpColor.setHex(0x947e6a); // warm sandstone/volcanic ridge
    }
    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }

  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const terrainDetailTex = createTerrainDetailTexture(anisotropy);
  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: terrainDetailTex,
    bumpMap: terrainDetailTex,
    bumpScale: 0.34,
    roughness: 0.87,
    metalness: 0.04,
  });
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);

  // 1B. Atmospheric GTA Gradient Sky Dome (Sun Disc, Mie Glow, Night Stars, Horizon Haze)
  const skyUniforms = {
    uZenithColor: { value: new THREE.Color(0x1f194e) },
    uMidColor: { value: new THREE.Color(0xd14c7e) },
    uHorizonColor: { value: new THREE.Color(0xffb066) },
    uOvercastColor: { value: new THREE.Color(0x6e6a78) },
    uSunDir: { value: new THREE.Vector3(320, 145, -240).normalize() },
    uSunColor: { value: new THREE.Color(0xffe19c) },
    uOvercastMix: { value: 0.15 },
    uStarStrength: { value: 0.0 },
    uTime: { value: 0.0 },
  };

  const skyMat = new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uZenithColor;
      uniform vec3 uMidColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uOvercastColor;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uOvercastMix;
      uniform float uStarStrength;
      uniform float uTime;
      varying vec3 vWorldDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, 0.0, 1.0);

        // Rich 3-band GTA coastal atmospheric gradient
        float band1 = smoothstep(0.0, 0.24, h);
        float band2 = smoothstep(0.18, 0.78, h);
        vec3 sky = mix(uHorizonColor, uMidColor, band1);
        sky = mix(sky, uZenithColor, band2);

        // Warm horizon atmospheric glow near sun azimuth
        float sunAmt = max(dot(dir, normalize(uSunDir)), 0.0);
        float mieGlow = pow(sunAmt, 6.0) * 0.42 + pow(sunAmt, 28.0) * 0.55;
        float sunDisc = smoothstep(0.9985, 0.9994, sunAmt);
        float clearSunMask = 1.0 - uOvercastMix * 0.85;
        sky += uSunColor * mieGlow * clearSunMask;
        sky = mix(sky, vec3(1.0, 0.98, 0.92), sunDisc * clearSunMask);

        // Subtle horizon mist band & overcast cloud dimming
        sky = mix(sky, uOvercastColor, uOvercastMix * (0.55 + 0.35 * (1.0 - h)));

        // Night stars above horizon
        if (uStarStrength > 0.01 && dir.y > 0.08) {
          vec2 starUv = floor(dir.xz / (dir.y + 0.35) * 190.0);
          float starSeed = hash21(starUv);
          if (starSeed > 0.9935) {
            float twinkle = 0.65 + 0.35 * sin(uTime * 2.4 + starSeed * 90.0);
            sky += vec3(0.88, 0.93, 1.0) * twinkle * uStarStrength * smoothstep(0.08, 0.35, dir.y) * clearSunMask;
          }
        }

        // Below horizon ocean bounce tint
        if (dir.y < 0.0) {
          sky = mix(sky, uHorizonColor * 0.62, clamp(-dir.y * 4.0, 0.0, 1.0));
        }

        gl_FragColor = vec4(sky, 1.0);
      }
    `,
  });

  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(2250, 32, 20), skyMat);
  skyDome.frustumCulled = false;
  skyDome.renderOrder = -10;
  group.add(skyDome);

  // 2. Animated Sunlit Coastal Ocean (PBR MeshStandardMaterial + Wave + Solar Specular Glint)
  const oceanUniforms = {
    uTime: { value: 0 },
    uWaveAmp: { value: 1.0 },
    uSunDir: { value: new THREE.Vector3(320, 145, -240).normalize() },
    uSunColor: { value: new THREE.Color(0xffd28a) },
    uSunStrength: { value: 1.0 },
  };
  const oceanGeo = new THREE.PlaneGeometry(5200, 5200, 72, 72);
  oceanGeo.rotateX(-Math.PI / 2);

  const oceanMaterial = new THREE.MeshStandardMaterial({
    color: 0x0b6c85,
    roughness: 0.14,
    metalness: 0.34,
    transparent: true,
    opacity: 0.94,
  });

  oceanMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = oceanUniforms.uTime;
    shader.uniforms.uWaveAmp = oceanUniforms.uWaveAmp;
    shader.uniforms.uSunDir = oceanUniforms.uSunDir;
    shader.uniforms.uSunColor = oceanUniforms.uSunColor;
    shader.uniforms.uSunStrength = oceanUniforms.uSunStrength;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        uniform float uWaveAmp;
        varying vec3 vOceanWorldPos;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float waveA = sin(position.x * 0.022 + uTime * 1.15) * 0.55 * uWaveAmp;
        float waveB = cos(position.z * 0.026 - uTime * 0.92) * 0.45 * uWaveAmp;
        transformed.y += waveA + waveB;
        vOceanWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform float uSunStrength;
        varying vec3 vOceanWorldPos;`,
      )
      .replace(
        '#include <dithering_fragment>',
        `vec3 viewDirW = normalize(cameraPosition - vOceanWorldPos);
        float ripple1 = sin(vOceanWorldPos.x * 0.14 + uTime * 1.8) * cos(vOceanWorldPos.z * 0.13 - uTime * 1.4);
        float ripple2 = sin((vOceanWorldPos.x + vOceanWorldPos.z) * 0.085 - uTime * 1.1);
        float ripple3 = cos((vOceanWorldPos.x * 0.21 - vOceanWorldPos.z * 0.19) + uTime * 2.1);
        vec3 rippleN = normalize(vec3((ripple1 + ripple3 * 0.45) * 0.085, 1.0, (ripple2 - ripple3 * 0.35) * 0.085));
        vec3 halfVec = normalize(normalize(uSunDir) + viewDirW);

        // Vice City / Leonida turquoise shallow-reef coastal glow near island beaches
        float dCity = length((vOceanWorldPos.xz - vec2(95.0, -20.0)) / vec2(225.0, 235.0));
        float dAir = length((vOceanWorldPos.xz - vec2(-310.0, 235.0)) / vec2(165.0, 175.0));
        float dMil = length((vOceanWorldPos.xz - vec2(-320.0, -290.0)) / vec2(155.0, 148.0));
        float dPort = length((vOceanWorldPos.xz - vec2(210.0, 385.0)) / vec2(175.0, 140.0));
        float nearShore = min(min(dCity, dAir), min(dMil, dPort));
        float reefMask = 1.0 - smoothstep(0.86, 1.38, nearShore);
        float surfLine = smoothstep(0.96, 0.88, nearShore) * (0.45 + 0.55 * sin(nearShore * 48.0 - uTime * 2.4));
        vec3 turquoiseTint = vec3(0.05, 0.56, 0.62) * (0.35 + 0.65 * uSunStrength);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb * 0.65 + turquoiseTint * 0.55, reefMask * 0.65);
        gl_FragColor.rgb += vec3(0.75, 0.92, 0.96) * clamp(surfLine, 0.0, 1.0) * 0.18 * (0.35 + 0.65 * uSunStrength);

        // Fresnel sky-bounce + dual solar specular path + crisp wave-crest sparkles
        float fresnel = pow(1.0 - max(dot(rippleN, viewDirW), 0.0), 4.0);
        float glint = pow(max(dot(rippleN, halfVec), 0.0), 112.0) * 1.45;
        float broadSheen = pow(max(dot(rippleN, halfVec), 0.0), 16.0) * 0.22;
        float foamCrest = smoothstep(0.82, 0.98, ripple1 * 0.55 + ripple2 * 0.45) * 0.09;
        gl_FragColor.rgb += uSunColor * (glint + broadSheen + fresnel * 0.12) * uSunStrength + vec3(foamCrest) * uSunStrength;
        #include <dithering_fragment>`,
      );
  };

  const ocean = new THREE.Mesh(oceanGeo, oceanMaterial);
  ocean.position.y = 0;
  ocean.receiveShadow = true;
  group.add(ocean);

  // 3. Downtown Road Grid Overlay (offset slightly above plateau to avoid Z-fighting)
  const roadTex = createRoadGridTexture(anisotropy);
  const roadPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(295, 325),
    new THREE.MeshStandardMaterial({
      map: roadTex,
      roughness: 0.86,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  roadPlane.rotation.x = -Math.PI / 2;
  roadPlane.position.set(95, 5.25, -18);
  roadPlane.receiveShadow = true;
  group.add(roadPlane);

  // 4. Downtown Skyscrapers (3 Distinct Facade Families + Rooftops & Helipads)
  const dayGlassTex = createBuildingFacadeTexture(anisotropy, 'glass', false);
  const nightGlassTex = createBuildingFacadeTexture(anisotropy, 'glass', true);
  const dayPastelTex = createBuildingFacadeTexture(anisotropy, 'pastel', false);
  const nightPastelTex = createBuildingFacadeTexture(anisotropy, 'pastel', true);
  const dayConcreteTex = createBuildingFacadeTexture(anisotropy, 'concrete', false);
  const nightConcreteTex = createBuildingFacadeTexture(anisotropy, 'concrete', true);

  const buildingBumpTex = createBuildingBumpTexture(anisotropy);
  const glassMat = new THREE.MeshStandardMaterial({
    map: dayGlassTex,
    bumpMap: buildingBumpTex,
    bumpScale: 0.45,
    roughness: 0.18,
    metalness: 0.64,
    emissive: new THREE.Color(0x000000),
  });
  const pastelMat = new THREE.MeshStandardMaterial({
    map: dayPastelTex,
    bumpMap: buildingBumpTex,
    bumpScale: 0.68,
    roughness: 0.62,
    metalness: 0.08,
    emissive: new THREE.Color(0x000000),
  });
  const concreteMat = new THREE.MeshStandardMaterial({
    map: dayConcreteTex,
    bumpMap: buildingBumpTex,
    bumpScale: 0.72,
    roughness: 0.76,
    metalness: 0.08,
    emissive: new THREE.Color(0x000000),
  });

  const helipadTex = createHelipadTexture(anisotropy);
  const helipadMat = new THREE.MeshStandardMaterial({ map: helipadTex, roughness: 0.75 });
  const roofTrimMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.55, metalness: 0.45 });
  const spireMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.3, metalness: 0.8 });
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0xff2a3c,
    emissive: 0xff2a3c,
    emissiveIntensity: 2.6,
  });

  interface BuildingSpec {
    x: number;
    z: number;
    w: number;
    h: number;
    d: number;
    crownH: number;
    family: 'glass' | 'pastel' | 'concrete';
    hasHelipad?: boolean;
    hasSpire?: boolean;
    colorTint: number;
  }

  const buildingSpecs: BuildingSpec[] = [];
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // City grid blocks in Downtown Solara (leave clear wide avenues for Knife Flight stunts!)
  const cols = [-22, 18, 58, 98, 138, 178, 214];
  const rows = [-145, -102, -58, -14, 30, 74, 118];
  const pastelPalette = [0xffd6cc, 0xffe4b8, 0xd4f4ec, 0xf8d1e4, 0xfdf2d0];
  const glassPalette = [0xcbe8ff, 0xa8d4f0, 0xdfeeff, 0x99d6dc];

  for (let c = 0; c < cols.length; c++) {
    for (let r = 0; r < rows.length; r++) {
      // Leave central plaza open for dramatic skyline breathing room
      if (c === 3 && r === 3) continue;

      const bx = cols[c] + (rand() - 0.5) * 4;
      const bz = rows[r] + (rand() - 0.5) * 4;
      const distToCore = Math.hypot(bx - 98, bz + 14);
      const isCore = distToCore < 95;
      const w = 16 + rand() * 11;
      const d = 16 + rand() * 11;
      const h = isCore ? 48 + rand() * 68 : 22 + rand() * 34;

      const roll = rand();
      const family: 'glass' | 'pastel' | 'concrete' =
        isCore && roll < 0.62 ? 'glass' : roll < 0.8 ? 'pastel' : 'concrete';

      const colorTint =
        family === 'glass'
          ? glassPalette[Math.floor(rand() * glassPalette.length)]
          : family === 'pastel'
            ? pastelPalette[Math.floor(rand() * pastelPalette.length)]
            : 0xe2ddd5;

      const crownH = h > 56 ? 9 + Math.floor(rand() * 11) : 0;
      buildingSpecs.push({
        x: bx,
        z: bz,
        w,
        h,
        d,
        crownH,
        family,
        hasHelipad: h > 66 && rand() > 0.45,
        hasSpire: h > 84,
        colorTint,
      });
    }
  }

  // Flagship Maze-Bank-inspired Solara Spire in downtown core
  buildingSpecs.push({
    x: 98,
    z: -14,
    w: 24,
    h: 138,
    d: 24,
    crownH: 16,
    family: 'glass',
    hasHelipad: true,
    hasSpire: true,
    colorTint: 0xe0f2fe,
  });

  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const families: Array<{ key: 'glass' | 'pastel' | 'concrete'; mat: THREE.MeshStandardMaterial }> = [
    { key: 'glass', mat: glassMat },
    { key: 'pastel', mat: pastelMat },
    { key: 'concrete', mat: concreteMat },
  ];

  const dummy = new THREE.Object3D();
  const cObj = new THREE.Color();

  for (const fam of families) {
    const items = buildingSpecs.filter((b) => b.family === fam.key);
    const crownItems = items.filter((b) => b.crownH > 0);
    const inst = new THREE.InstancedMesh(unitBox, fam.mat, items.length);
    inst.castShadow = true;
    inst.receiveShadow = true;

    const crownInst =
      crownItems.length > 0 ? new THREE.InstancedMesh(unitBox, fam.mat, crownItems.length) : null;
    if (crownInst) {
      crownInst.castShadow = true;
      crownInst.receiveShadow = true;
    }

    let crownIdx = 0;
    items.forEach((b, i) => {
      const groundY = Math.max(4.8, getTerrainHeight(b.x, b.z));
      dummy.position.set(b.x, groundY + b.h * 0.5, b.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(b.w, b.h, b.d);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      cObj.setHex(b.colorTint);
      inst.setColorAt(i, cObj);

      // Stepped Art-Deco penthouse setback tier on tall towers
      if (b.crownH > 0 && crownInst) {
        dummy.position.set(b.x, groundY + b.h + b.crownH * 0.5, b.z);
        dummy.scale.set(b.w * 0.68, b.crownH, b.d * 0.68);
        dummy.updateMatrix();
        crownInst.setMatrixAt(crownIdx, dummy.matrix);
        crownInst.setColorAt(crownIdx, cObj);
        crownIdx++;
      }

      const totalH = b.h + b.crownH;
      obstacles.push({
        minX: b.x - b.w * 0.5,
        maxX: b.x + b.w * 0.5,
        minY: groundY,
        maxY: groundY + totalH,
        minZ: b.z - b.d * 0.5,
        maxZ: b.z + b.d * 0.5,
        label: 'Downtown Building',
        isDowntown: true,
      });

      // Rooftop mechanical crown / helipad / spire
      const roofY = groundY + totalH;
      const capScale = b.crownH > 0 ? 0.64 : 0.92;
      const cap = new THREE.Mesh(
        new THREE.BoxGeometry(b.w * capScale, 1.4, b.d * capScale),
        roofTrimMat,
      );
      cap.position.set(b.x, roofY + 0.7, b.z);
      group.add(cap);

      if (b.hasHelipad) {
        const padScale = b.crownH > 0 ? 0.54 : 0.65;
        const pad = new THREE.Mesh(new THREE.PlaneGeometry(b.w * padScale, b.d * padScale), helipadMat);
        pad.rotation.x = -Math.PI / 2;
        pad.position.set(b.x, roofY + 1.48, b.z);
        group.add(pad);
      }

      if (b.hasSpire) {
        const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 1.1, 22, 6), spireMat);
        spire.position.set(b.x, roofY + 12, b.z);
        group.add(spire);

        const bLight = new THREE.Mesh(new THREE.SphereGeometry(0.95, 8, 8), beaconMat);
        bLight.position.set(b.x, roofY + 23.2, b.z);
        group.add(bLight);
      }
    });

    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.computeBoundingSphere();
    group.add(inst);

    if (crownInst) {
      crownInst.instanceMatrix.needsUpdate = true;
      if (crownInst.instanceColor) crownInst.instanceColor.needsUpdate = true;
      crownInst.computeBoundingSphere();
      group.add(crownInst);
    }
  }

  // 4B. Vice City Glowing Neon Roofline Trim Strips (Magenta, Electric Cyan, Warm Gold)
  const neonPinkMat = new THREE.MeshStandardMaterial({
    color: 0xff4d94,
    emissive: 0xff2e84,
    emissiveIntensity: 1.5,
    roughness: 0.25,
    metalness: 0.1,
  });
  const neonCyanMat = new THREE.MeshStandardMaterial({
    color: 0x38e8ff,
    emissive: 0x06b6d4,
    emissiveIntensity: 1.5,
    roughness: 0.25,
    metalness: 0.1,
  });
  const neonGoldMat = new THREE.MeshStandardMaterial({
    color: 0xfde047,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.35,
    roughness: 0.25,
    metalness: 0.1,
  });
  const neonMats = [neonPinkMat, neonCyanMat, neonGoldMat];
  const neonBuckets: BuildingSpec[][] = [[], [], []];
  buildingSpecs.forEach((b, idx) => {
    if (b.h > 36 || b.family === 'pastel') {
      neonBuckets[idx % 3].push(b);
    }
  });
  for (let nb = 0; nb < neonBuckets.length; nb++) {
    const items = neonBuckets[nb];
    if (items.length === 0) continue;
    const stripInst = new THREE.InstancedMesh(unitBox, neonMats[nb], items.length);
    items.forEach((b, idx) => {
      const groundY = Math.max(4.8, getTerrainHeight(b.x, b.z));
      const stripScale = b.crownH > 0 ? 0.69 : 0.99;
      dummy.position.set(b.x, groundY + b.h + b.crownH + 1.15, b.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(b.w * stripScale, 0.72, b.d * stripScale);
      dummy.updateMatrix();
      stripInst.setMatrixAt(idx, dummy.matrix);
    });
    stripInst.instanceMatrix.needsUpdate = true;
    stripInst.computeBoundingSphere();
    group.add(stripInst);
  }

  // 4C. Iconic GTA Rooftop Skyline Billboards
  const billboardDefs = [
    {
      x: 58,
      z: 30,
      rotY: -0.35,
      title: 'VICE AIR',
      subtitle: 'FLY HIGH · PAY NEVER',
      bgTop: '#ff2e84',
      bgBottom: '#2d124d',
      accent: '#facc15',
    },
    {
      x: 138,
      z: -58,
      rotY: 0.55,
      title: 'ZEST COLA',
      subtitle: '100% PURE ADRENALINE',
      bgTop: '#16a34a',
      bgBottom: '#064e3b',
      accent: '#a3e635',
    },
    {
      x: 18,
      z: 74,
      rotY: -0.78,
      title: 'CLUB PALM',
      subtitle: 'SOLARA STRIP · OPEN ALL NIGHT',
      bgTop: '#0284c7',
      bgBottom: '#1e1b4b',
      accent: '#ff5e94',
    },
    {
      x: 178,
      z: 30,
      rotY: 0.2,
      title: 'VICE RAVE',
      subtitle: '84.5 FM · EDM NON-STOP',
      bgTop: '#ea580c',
      bgBottom: '#450a0a',
      accent: '#fde047',
    },
  ];
  const billboardMats: THREE.MeshStandardMaterial[] = [];
  const billboardBackMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.7, metalness: 0.5 });

  for (const bb of billboardDefs) {
    // Match nearest downtown building to mount cleanly on its roof
    let host = buildingSpecs[0];
    let bestD = Infinity;
    for (const b of buildingSpecs) {
      const dist = Math.hypot(b.x - bb.x, b.z - bb.z);
      if (dist < bestD && b.h < 120) {
        bestD = dist;
        host = b;
      }
    }
    const gy = Math.max(4.8, getTerrainHeight(host.x, host.z));
    const roofY = gy + host.h + host.crownH + 1.5;

    const bbTex = createBillboardTexture(anisotropy, bb.title, bb.subtitle, bb.bgTop, bb.bgBottom, bb.accent);
    const faceMat = new THREE.MeshStandardMaterial({
      map: bbTex,
      emissiveMap: bbTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.45,
      roughness: 0.35,
      metalness: 0.15,
    });
    billboardMats.push(faceMat);

    const bbGroup = new THREE.Group();
    const board = new THREE.Mesh(
      new THREE.BoxGeometry(16, 8, 0.7),
      [billboardBackMat, billboardBackMat, billboardBackMat, billboardBackMat, faceMat, faceMat],
    );
    board.position.y = 6.2;
    bbGroup.add(board);

    for (const sx of [-5.5, 5.5]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.65, 3.2, 0.65), roofTrimMat);
      strut.position.set(sx, 1.6, 0);
      bbGroup.add(strut);
    }

    bbGroup.position.set(host.x, roofY, host.z);
    bbGroup.rotation.y = bb.rotY;
    group.add(bbGroup);
  }

  // 4D. Moving Downtown Avenue Traffic (Glowing Headlights & Taillights along City Streets)
  interface TrafficCar {
    axis: 'x' | 'z';
    lanePos: number;
    minCoord: number;
    maxCoord: number;
    dir: 1 | -1;
    speed: number;
    offset: number;
    isHeadlight: boolean;
  }
  const trafficCars: TrafficCar[] = [];
  const avenueXs = [-42, -2, 38, 78, 118, 158, 196];
  const avenueZs = [-124, -80, -36, 8, 52, 96];

  for (let i = 0; i < avenueXs.length; i++) {
    const ax = avenueXs[i];
    for (let k = 0; k < 4; k++) {
      const dir: 1 | -1 = k % 2 === 0 ? 1 : -1;
      trafficCars.push({
        axis: 'z',
        lanePos: ax + dir * 2.2,
        minCoord: -165,
        maxCoord: 132,
        dir,
        speed: 14 + (i * 3 + k * 5) % 11,
        offset: ((i * 47 + k * 79) % 290),
        isHeadlight: dir === 1,
      });
    }
  }
  for (let i = 0; i < avenueZs.length; i++) {
    const az = avenueZs[i];
    for (let k = 0; k < 4; k++) {
      const dir: 1 | -1 = k % 2 === 0 ? 1 : -1;
      trafficCars.push({
        axis: 'x',
        lanePos: az + dir * 2.2,
        minCoord: -46,
        maxCoord: 232,
        dir,
        speed: 13 + (i * 4 + k * 6) % 10,
        offset: ((i * 53 + k * 67) % 270),
        isHeadlight: dir === 1,
      });
    }
  }

  const trafficGeo = new THREE.BoxGeometry(1.7, 0.85, 3.6);
  const trafficMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xffffff,
    emissiveIntensity: 1.4,
    roughness: 0.3,
    metalness: 0.2,
  });
  const trafficInst = new THREE.InstancedMesh(trafficGeo, trafficMat, trafficCars.length);
  trafficCars.forEach((car, i) => {
    cObj.setHex(car.isHeadlight ? 0xfff3c4 : 0xff3b3b);
    trafficInst.setColorAt(i, cObj);
  });
  if (trafficInst.instanceColor) trafficInst.instanceColor.needsUpdate = true;
  trafficInst.frustumCulled = false;
  group.add(trafficInst);

  // 5. Airport Peninsula (Runway, Hangars, Control Tower)
  const runwayTex = createRunwayTexture(anisotropy);
  const runway = new THREE.Mesh(
    new THREE.PlaneGeometry(34, 215),
    new THREE.MeshStandardMaterial({
      map: runwayTex,
      roughness: 0.85,
      metalness: 0.06,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  runway.rotation.x = -Math.PI / 2;
  runway.position.set(-315, 5.2, 240);
  runway.receiveShadow = true;
  group.add(runway);

  // Runway 27 Glowing Edge, Approach Threshold & End Lights
  const rwyLightGeo = new THREE.SphereGeometry(0.55, 6, 6);
  const rwyEdgeMat = new THREE.MeshStandardMaterial({
    color: 0xfff7d6,
    emissive: 0xfde047,
    emissiveIntensity: 2.2,
  });
  const rwyGreenMat = new THREE.MeshStandardMaterial({
    color: 0x4ade80,
    emissive: 0x22c55e,
    emissiveIntensity: 2.4,
  });
  const rwyRedMat = new THREE.MeshStandardMaterial({
    color: 0xf87171,
    emissive: 0xef4444,
    emissiveIntensity: 2.4,
  });
  const edgePositions: Array<[number, number]> = [];
  for (let rz = 138; rz <= 342; rz += 17) {
    edgePositions.push([-332.8, rz], [-297.2, rz]);
  }
  const edgeLights = new THREE.InstancedMesh(rwyLightGeo, rwyEdgeMat, edgePositions.length);
  edgePositions.forEach(([lx, lz], i) => {
    dummy.position.set(lx, 5.75, lz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    edgeLights.setMatrixAt(i, dummy.matrix);
  });
  edgeLights.instanceMatrix.needsUpdate = true;
  group.add(edgeLights);

  const threshLights = new THREE.InstancedMesh(rwyLightGeo, rwyGreenMat, 6);
  const endLights = new THREE.InstancedMesh(rwyLightGeo, rwyRedMat, 6);
  for (let i = 0; i < 6; i++) {
    const lx = -330 + i * 6;
    dummy.position.set(lx, 5.75, 347.5);
    dummy.scale.setScalar(1.1);
    dummy.updateMatrix();
    threshLights.setMatrixAt(i, dummy.matrix);

    dummy.position.set(lx, 5.75, 132.5);
    dummy.updateMatrix();
    endLights.setMatrixAt(i, dummy.matrix);
  }
  threshLights.instanceMatrix.needsUpdate = true;
  endLights.instanceMatrix.needsUpdate = true;
  group.add(threshLights, endLights);

  // Airport hangars
  const hangarMat = new THREE.MeshStandardMaterial({ color: 0xdbe4ee, roughness: 0.55, metalness: 0.35 });
  const hangarRoofMat = new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.42, metalness: 0.45 });
  for (const hz of [190, 248, 300]) {
    const hangar = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(24, 10, 26), hangarMat);
    body.position.y = 5;
    body.castShadow = true;
    hangar.add(body);

    const roof = new THREE.Mesh(new THREE.CylinderGeometry(12, 12, 26.2, 12, 1, false, 0, Math.PI), hangarRoofMat);
    roof.rotation.z = Math.PI / 2;
    roof.rotation.y = Math.PI / 2;
    roof.position.y = 10;
    hangar.add(roof);

    const gy = getTerrainHeight(-266, hz);
    hangar.position.set(-266, gy, hz);
    group.add(hangar);

    obstacles.push({
      minX: -278,
      maxX: -254,
      minY: gy,
      maxY: gy + 16,
      minZ: hz - 13,
      maxZ: hz + 13,
      label: 'Airport Hangar',
    });
  }

  const controlTower = buildControlTower();
  const ctY = getTerrainHeight(-258, 148);
  controlTower.position.set(-258, ctY, 148);
  group.add(controlTower);
  obstacles.push({
    minX: -265,
    maxX: -251,
    minY: ctY,
    maxY: ctY + 39,
    minZ: 141,
    maxZ: 155,
    label: 'Airport Control Tower',
  });

  // 6. Fort Solara Restricted Military Island (North-West)
  const milRunway = new THREE.Mesh(
    new THREE.PlaneGeometry(26, 150),
    new THREE.MeshStandardMaterial({
      map: runwayTex,
      roughness: 0.88,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  milRunway.rotation.x = -Math.PI / 2;
  milRunway.rotation.z = Math.PI / 4;
  milRunway.position.set(-325, 5.8, -295);
  group.add(milRunway);

  const radarPositions: Array<[number, number]> = [
    [-268, -248],
    [-365, -342],
  ];
  for (const [rx, rz] of radarPositions) {
    const dome = buildRadarDome();
    const ry = getTerrainHeight(rx, rz);
    dome.position.set(rx, ry, rz);
    group.add(dome);
    obstacles.push({
      minX: rx - 8,
      maxX: rx + 8,
      minY: ry,
      maxY: ry + 23,
      minZ: rz - 8,
      maxZ: rz + 8,
      label: 'Fort Solara Radar Dome',
    });
  }

  // Glowing red perimeter ring markers around restricted airspace
  const perimeterRing = new THREE.Mesh(
    new THREE.RingGeometry(RESTRICTED_ZONE.radius - 2.5, RESTRICTED_ZONE.radius, 64),
    new THREE.MeshBasicMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: 0.34,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  perimeterRing.rotation.x = -Math.PI / 2;
  perimeterRing.position.set(RESTRICTED_ZONE.cx, 1.2, RESTRICTED_ZONE.cz);
  group.add(perimeterRing);

  // 7. Solara Bay Suspension Bridge (Connects Downtown to Industrial Port!)
  const bridgeCenter = new THREE.Vector3(165, 0, 232);
  const bridge = buildSuspensionBridge();
  bridge.position.copy(bridgeCenter);
  group.add(bridge);

  // Collision boxes for the 2 bridge towers + deck (leaves clean fly-through gap UNDER the deck from y = 0..24!)
  for (const tz of [-52, 52]) {
    obstacles.push({
      minX: bridgeCenter.x - 12,
      maxX: bridgeCenter.x + 12,
      minY: 0,
      maxY: 70,
      minZ: bridgeCenter.z + tz - 3,
      maxZ: bridgeCenter.z + tz + 3,
      label: 'Suspension Bridge Tower',
    });
  }
  obstacles.push({
    minX: bridgeCenter.x - 9.5,
    maxX: bridgeCenter.x + 9.5,
    minY: 24.5,
    maxY: 28,
    minZ: bridgeCenter.z - 128,
    maxZ: bridgeCenter.z + 128,
    label: 'Suspension Bridge Deck',
  });

  // 8. Industrial Cargo Port (South-East Island: Containers & Gantry Cranes)
  const containerColors = [0xdc2626, 0x2563eb, 0xf59e0b, 0x059669, 0x7c3aed];
  const containerGeo = new THREE.BoxGeometry(10, 4.2, 4.4);
  const containerMat = new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.38 });
  const containerCount = 48;
  const containers = new THREE.InstancedMesh(containerGeo, containerMat, containerCount);
  containers.castShadow = true;
  containers.receiveShadow = true;

  for (let i = 0; i < containerCount; i++) {
    const col = i % 6;
    const row = Math.floor(i / 6) % 4;
    const stack = Math.floor(i / 24);
    const cx = 138 + col * 14 + (rand() - 0.5) * 1.5;
    const cz = 342 + row * 12;
    const cy = Math.max(4.4, getTerrainHeight(cx, cz)) + 2.1 + stack * 4.3;
    dummy.position.set(cx, cy, cz);
    dummy.rotation.set(0, (rand() - 0.5) * 0.08, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    containers.setMatrixAt(i, dummy.matrix);
    cObj.setHex(containerColors[i % containerColors.length]);
    containers.setColorAt(i, cObj);
  }
  containers.instanceMatrix.needsUpdate = true;
  if (containers.instanceColor) containers.instanceColor.needsUpdate = true;
  containers.computeBoundingSphere();
  group.add(containers);

  // Port gantry cranes
  const craneMat = new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.48, metalness: 0.5 });
  for (const cx of [145, 205, 265]) {
    const crane = new THREE.Group();
    const cy = Math.max(4.2, getTerrainHeight(cx, 314));
    for (const lx of [-6, 6]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(1.5, 28, 1.8), craneMat);
      leg.position.set(lx, 14, 0);
      leg.castShadow = true;
      crane.add(leg);
    }
    const boom = new THREE.Mesh(new THREE.BoxGeometry(16, 2.2, 26), craneMat);
    boom.position.set(0, 28.5, -5);
    crane.add(boom);
    crane.position.set(cx, cy, 314);
    group.add(crane);
  }

  // 9. Mount Solara "SOLARA" Landmark Sign & Radio Mast
  const signPos = new THREE.Vector3(382, getTerrainHeight(382, -25), -25);
  const solaraSign = buildSolaraSign();
  solaraSign.position.copy(signPos);
  solaraSign.rotation.y = -Math.PI / 2; // faces Downtown Solara
  group.add(solaraSign);

  const radioMastX = 438;
  const radioMastZ = -35;
  const radioMastY = getTerrainHeight(radioMastX, radioMastZ);
  const radioMast = new THREE.Mesh(
    new THREE.CylinderGeometry(0.45, 2.2, 58, 6),
    new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.45, metalness: 0.55 }),
  );
  radioMast.position.set(radioMastX, radioMastY + 29, radioMastZ);
  group.add(radioMast);

  const mastBeacon = new THREE.Mesh(new THREE.SphereGeometry(1.4, 8, 8), beaconMat);
  mastBeacon.position.set(radioMastX, radioMastY + 59, radioMastZ);
  group.add(mastBeacon);

  // 10. Sculpted Arching GTA Palm Trees (Curved Leaning Trunks + Radiating Tropical Frond Canopies)
  const palmPositions: Array<{ x: number; y: number; z: number; scale: number; rot: number }> = [];
  // Dedicated Vice Beach oceanfront palm row (iconic Ocean Drive boulevard look!)
  for (let pz = -132; pz <= 118; pz += 14) {
    if (pz > -38 && pz < -10) continue; // clear gap for Solara Ferris Pier entrance
    const px = -49 + (rand() - 0.5) * 3;
    const py = getTerrainHeight(px, pz);
    if (py > 1.2) {
      palmPositions.push({ x: px, y: py, z: pz, scale: 0.95 + rand() * 0.25, rot: rand() * Math.PI * 2 });
    }
  }
  for (let i = 0; i < 340; i++) {
    const px = (rand() - 0.5) * 1150;
    const pz = (rand() - 0.5) * 1050;
    const py = getTerrainHeight(px, pz);
    // Keep off water, off airport runway, off downtown road core
    if (py < 1.2 || py > 24) continue;
    if (px > -42 && px < 236 && pz > -165 && pz < 142) continue;
    if (px > -360 && px < -250 && pz > 120 && pz < 360) continue;
    if (px > 115 && px < 310 && pz > 305 && pz < 445) continue;
    palmPositions.push({
      x: px,
      y: py,
      z: pz,
      scale: 0.85 + rand() * 0.34,
      rot: rand() * Math.PI * 2,
    });
  }

  // Curved leaning tropical palm trunk along a CatmullRomCurve3
  const trunkCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.42, 3.6, 0.12),
    new THREE.Vector3(1.05, 7.2, 0.2),
    new THREE.Vector3(1.42, 10.2, 0.14),
  ]);
  const trunkGeo = new THREE.TubeGeometry(trunkCurve, 8, 0.32, 6, false);
  // Taper trunk radius slightly from sturdy base to slender crown
  const tPos = trunkGeo.attributes.position;
  for (let i = 0; i < tPos.count; i++) {
    const vy = tPos.getY(i);
    const t = THREE.MathUtils.clamp(vy / 10.2, 0, 1);
    const center = trunkCurve.getPoint(t);
    const taper = THREE.MathUtils.lerp(1.48, 0.68, t);
    tPos.setX(i, center.x + (tPos.getX(i) - center.x) * taper);
    tPos.setZ(i, center.z + (tPos.getZ(i) - center.z) * taper);
  }
  trunkGeo.computeVertexNormals();
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x8a6948, roughness: 0.9, metalness: 0.02 });
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, palmPositions.length);

  // Build single merged multi-frond splayed tropical palm canopy at the curved trunk tip (1.42, 10.2, 0.14)
  const buildPalmFrondClusterGeometry = (): THREE.BufferGeometry => {
    const frondCount = 7;
    const positions: number[] = [];
    const normals: number[] = [];
    const indices: number[] = [];
    let vOffset = 0;
    const originX = 1.42;
    const originY = 10.15;
    const originZ = 0.14;

    for (let f = 0; f < frondCount; f++) {
      const ang = (f / frondCount) * Math.PI * 2 + (f % 2) * 0.18;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const len = f % 2 === 0 ? 4.8 : 4.1;
      const lift = f % 2 === 0 ? 1.15 : 1.75;
      const droop = f % 2 === 0 ? -1.45 : -0.75;
      const halfW = 0.72;

      // 4 cross-sections along arched frond blade (base -> arch peak -> mid -> drooping tip)
      const segs = [
        { s: 0.0, y: 0.0, w: 0.18 },
        { s: 0.36, y: lift, w: halfW },
        { s: 0.72, y: lift * 0.35, w: halfW * 0.78 },
        { s: 1.0, y: droop, w: 0.04 },
      ];
      for (const seg of segs) {
        const dist = seg.s * len;
        const cx = originX + ca * dist;
        const cy = originY + seg.y;
        const cz = originZ + sa * dist;
        const px = -sa * seg.w;
        const pz = ca * seg.w;
        // Left edge, ridge center (slightly raised for V-fold), right edge
        positions.push(
          cx + px, cy - 0.18, cz + pz,
          cx, cy + 0.12, cz,
          cx - px, cy - 0.18, cz - pz,
        );
        normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
      }
      for (let s = 0; s < segs.length - 1; s++) {
        const r0 = vOffset + s * 3;
        const r1 = vOffset + (s + 1) * 3;
        indices.push(r0, r1, r0 + 1, r0 + 1, r1, r1 + 1);
        indices.push(r0 + 1, r1 + 1, r0 + 2, r0 + 2, r1 + 1, r1 + 2);
      }
      vOffset += segs.length * 3;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  };

  const palmFrondGeo = buildPalmFrondClusterGeometry();
  const crownMat = new THREE.MeshStandardMaterial({
    color: 0x3b9e56,
    roughness: 0.68,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });
  const palmCrowns = new THREE.InstancedMesh(palmFrondGeo, crownMat, palmPositions.length);

  palmPositions.forEach((p, idx) => {
    dummy.position.set(p.x, p.y - 0.3, p.z);
    dummy.rotation.set(0, p.rot, (rand() - 0.5) * 0.12);
    dummy.scale.setScalar(p.scale);
    dummy.updateMatrix();
    trunks.setMatrixAt(idx, dummy.matrix);
    palmCrowns.setMatrixAt(idx, dummy.matrix);

    cObj.setHSL(0.34 + (rand() - 0.5) * 0.05, 0.58, 0.35 + (rand() - 0.5) * 0.07);
    palmCrowns.setColorAt(idx, cObj);
  });
  trunks.instanceMatrix.needsUpdate = true;
  palmCrowns.instanceMatrix.needsUpdate = true;
  if (palmCrowns.instanceColor) palmCrowns.instanceColor.needsUpdate = true;
  trunks.computeBoundingSphere();
  palmCrowns.computeBoundingSphere();
  group.add(trunks, palmCrowns);

  // 10B. Vice Beach Oceanfront Strip (Promenade Streetlamps + Colorful Miami Beach Cabanas)
  const lampCount = 18;
  const lampPoleGeo = new THREE.CylinderGeometry(0.14, 0.22, 7.6, 6);
  lampPoleGeo.translate(0, 3.8, 0);
  const lampPoleMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.72 });
  const lampGlobeGeo = new THREE.SphereGeometry(0.55, 8, 8);
  const lampGlobeMat = new THREE.MeshStandardMaterial({
    color: 0xffedd5,
    emissive: 0xffb347,
    emissiveIntensity: 1.8,
    roughness: 0.2,
  });
  const lampPoles = new THREE.InstancedMesh(lampPoleGeo, lampPoleMat, lampCount);
  const lampGlobes = new THREE.InstancedMesh(lampGlobeGeo, lampGlobeMat, lampCount);
  for (let i = 0; i < lampCount; i++) {
    const lz = -130 + i * 14.8;
    const lx = -45.5;
    const ly = Math.max(4.1, getTerrainHeight(lx, lz));
    dummy.position.set(lx, ly, lz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    lampPoles.setMatrixAt(i, dummy.matrix);
    dummy.position.set(lx, ly + 7.8, lz);
    dummy.updateMatrix();
    lampGlobes.setMatrixAt(i, dummy.matrix);
  }
  lampPoles.instanceMatrix.needsUpdate = true;
  lampGlobes.instanceMatrix.needsUpdate = true;
  lampPoles.computeBoundingSphere();
  lampGlobes.computeBoundingSphere();
  group.add(lampPoles, lampGlobes);

  // Beach umbrellas / cabanas along sandy Vice Beach
  const umbrellaCount = 26;
  const umbrellaTopGeo = new THREE.ConeGeometry(2.5, 1.05, 8);
  umbrellaTopGeo.translate(0, 2.75, 0);
  const umbrellaMat = new THREE.MeshStandardMaterial({ roughness: 0.75, metalness: 0.05 });
  const umbrellas = new THREE.InstancedMesh(umbrellaTopGeo, umbrellaMat, umbrellaCount);
  const cabanaColors = [0xff4d94, 0x22d3ee, 0xfbbf24, 0xf8fafc, 0xf97316];
  for (let i = 0; i < umbrellaCount; i++) {
    const uz = -124 + i * 9.6 + (rand() - 0.5) * 3.2;
    const ux = -61 + (rand() - 0.5) * 11;
    const uy = Math.max(0.6, getTerrainHeight(ux, uz));
    dummy.position.set(ux, uy, uz);
    dummy.rotation.set((rand() - 0.5) * 0.14, rand() * Math.PI * 2, (rand() - 0.5) * 0.14);
    dummy.scale.setScalar(0.85 + rand() * 0.35);
    dummy.updateMatrix();
    umbrellas.setMatrixAt(i, dummy.matrix);
    cObj.setHex(cabanaColors[i % cabanaColors.length]);
    umbrellas.setColorAt(i, cObj);
  }
  umbrellas.instanceMatrix.needsUpdate = true;
  if (umbrellas.instanceColor) umbrellas.instanceColor.needsUpdate = true;
  umbrellas.computeBoundingSphere();
  group.add(umbrellas);

  // 10C. Iconic Solara Neon Ferris Pier (Del Perro / Vice Pier extending west into Solara Bay!)
  const pierGroup = new THREE.Group();
  const pierZ = -24;
  const pierWoodMat = new THREE.MeshStandardMaterial({ color: 0x7c5c43, roughness: 0.88, metalness: 0.04 });
  const pierPilingMat = new THREE.MeshStandardMaterial({ color: 0x4b382a, roughness: 0.92 });
  const pierDeck = new THREE.Mesh(new THREE.BoxGeometry(96, 1.3, 14.5), pierWoodMat);
  pierDeck.position.set(-102, 5.2, pierZ);
  pierDeck.receiveShadow = true;
  pierGroup.add(pierDeck);

  // Pier support pilings into turquoise bay water
  const pilingGeo = new THREE.CylinderGeometry(0.45, 0.52, 11, 6);
  for (let px = -60; px >= -146; px -= 12) {
    for (const pzOff of [-6.0, 6.0]) {
      const piling = new THREE.Mesh(pilingGeo, pierPilingMat);
      piling.position.set(px, 0.2, pierZ + pzOff);
      pierGroup.add(piling);
    }
  }
  // Pier glowing promenade string lights
  const pierStringMat = new THREE.MeshStandardMaterial({
    color: 0xffe4b5,
    emissive: 0xff9f43,
    emissiveIntensity: 2.0,
  });
  for (let px = -62; px >= -142; px -= 16) {
    for (const pzOff of [-6.8, 6.8]) {
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.42, 6, 6), pierStringMat);
      bulb.position.set(px, 8.2, pierZ + pzOff);
      pierGroup.add(bulb);
    }
  }

  // Animated Neon Ferris Wheel at end of Solara Pier
  const ferrisCenterX = -134;
  const ferrisCenterY = 26.5;
  const ferrisRadius = 18.5;
  const ferrisLegMat = new THREE.MeshStandardMaterial({ color: 0xdbeafe, roughness: 0.35, metalness: 0.7 });
  for (const lzOff of [-4.2, 4.2]) {
    for (const lxTilt of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.65, 24.5, 6), ferrisLegMat);
      leg.position.set(ferrisCenterX + lxTilt * 4.5, 16.0, pierZ + lzOff);
      leg.rotation.z = lxTilt * 0.24;
      pierGroup.add(leg);
    }
  }

  const ferrisWheelGroup = new THREE.Group();
  ferrisWheelGroup.position.set(ferrisCenterX, ferrisCenterY, pierZ);

  const ferrisOuterRimMat = new THREE.MeshStandardMaterial({
    color: 0xff4da6,
    emissive: 0xff2e88,
    emissiveIntensity: 2.0,
    roughness: 0.2,
    metalness: 0.4,
  });
  const ferrisInnerRimMat = new THREE.MeshStandardMaterial({
    color: 0x38e8ff,
    emissive: 0x06b6d4,
    emissiveIntensity: 2.0,
    roughness: 0.2,
    metalness: 0.4,
  });
  const ferrisOuterRim = new THREE.Mesh(new THREE.TorusGeometry(ferrisRadius, 0.52, 8, 36), ferrisOuterRimMat);
  const ferrisInnerRim = new THREE.Mesh(new THREE.TorusGeometry(ferrisRadius * 0.64, 0.36, 8, 30), ferrisInnerRimMat);
  ferrisWheelGroup.add(ferrisOuterRim, ferrisInnerRim);

  // Spokes + 12 colorful glowing passenger gondolas
  const gondolaMat = new THREE.MeshStandardMaterial({
    color: 0xfef08a,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.1,
    roughness: 0.35,
  });
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, ferrisRadius * 2, 5), ferrisLegMat);
    spoke.rotation.z = a;
    if (i < 6) ferrisWheelGroup.add(spoke);

    const gondola = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.2, 2.8), gondolaMat);
    gondola.position.set(Math.cos(a) * ferrisRadius, Math.sin(a) * ferrisRadius, 0);
    ferrisWheelGroup.add(gondola);
  }
  const ferrisHub = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 1.8, 7.5, 10), ferrisInnerRimMat);
  ferrisHub.rotation.x = Math.PI / 2;
  ferrisWheelGroup.add(ferrisHub);
  pierGroup.add(ferrisWheelGroup);
  group.add(pierGroup);

  obstacles.push({
    minX: ferrisCenterX - ferrisRadius,
    maxX: ferrisCenterX + ferrisRadius,
    minY: 5,
    maxY: ferrisCenterY + ferrisRadius + 2,
    minZ: pierZ - 5.5,
    maxZ: pierZ + 5.5,
    label: 'Solara Ferris Wheel',
  });

  // 10D. Sweeping Downtown Nightclub Volumetric Sky Searchlights
  const searchlightSpecs = [
    { x: 58, y: 78, z: 30, color: 0xff4da6, phase: 0.0, speed: 0.42 },
    { x: 138, y: 84, z: -58, color: 0x38e8ff, phase: 1.7, speed: 0.36 },
    { x: 18, y: 66, z: -14, color: 0xfde047, phase: 3.1, speed: 0.48 },
    { x: 118, y: 92, z: 74, color: 0xc084fc, phase: 4.5, speed: 0.39 },
  ];
  const searchlightGeo = new THREE.ConeGeometry(11.5, 205, 14, 1, true);
  // Flip cone so narrow apex starts at roof (y=0) and flares wide into the sky (y=205)
  searchlightGeo.scale(1, -1, 1);
  searchlightGeo.translate(0, 102.5, 0);
  const searchlightMats: THREE.MeshBasicMaterial[] = [];
  const searchlightPivots: Array<{ pivot: THREE.Group; phase: number; speed: number }> = [];

  for (const sl of searchlightSpecs) {
    const mat = new THREE.MeshBasicMaterial({
      color: sl.color,
      transparent: true,
      opacity: 0.08,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    searchlightMats.push(mat);
    const pivot = new THREE.Group();
    pivot.position.set(sl.x, sl.y, sl.z);
    const beam = new THREE.Mesh(searchlightGeo, mat);
    pivot.add(beam);
    group.add(pivot);
    searchlightPivots.push({ pivot, phase: sl.phase, speed: sl.speed });
  }

  // 11. Pay 'n' Spray Aerial Transponder Jammer Gates (clear Wanted Level when flown through!)
  const gateLocations = [
    new THREE.Vector3(-140, 42, 165),
    new THREE.Vector3(285, 48, 220),
  ];
  for (const pos of gateLocations) {
    const gateGroup = new THREE.Group();
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(13.5, 0.95, 10, 32),
      new THREE.MeshStandardMaterial({
        color: 0x06b6d4,
        emissive: 0x06b6d4,
        emissiveIntensity: 1.4,
        roughness: 0.25,
        metalness: 0.6,
      }),
    );
    gateGroup.add(ring);

    const innerGlow = new THREE.Mesh(
      new THREE.CircleGeometry(12.5, 24),
      new THREE.MeshBasicMaterial({
        color: 0x22d3ee,
        transparent: true,
        opacity: 0.14,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    gateGroup.add(innerGlow);
    gateGroup.position.copy(pos);
    group.add(gateGroup);

    jammerGates.push({
      position: pos.clone(),
      radius: 15,
      mesh: gateGroup,
      cooldown: 0,
    });
  }

  // 12. Stylized Yachts / Cargo Ships on the Bay
  const boatHullMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35, metalness: 0.2 });
  const boatAccentMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.4, metalness: 0.3 });
  const boatPositions: Array<[number, number, number]> = [
    [-75, 0.6, 265],
    [-110, 0.6, -120],
    [295, 0.6, 175],
    [12, 0.6, 360],
    [-175, 0.6, 15],
  ];
  for (const [bx, by, bz] of boatPositions) {
    const yacht = new THREE.Group();
    const hull = new THREE.Mesh(new THREE.BoxGeometry(5.5, 2.2, 17), boatHullMat);
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(3.8, 2.4, 8), boatAccentMat);
    cabin.position.set(0, 2.0, 1.0);
    yacht.add(hull, cabin);
    yacht.position.set(bx, by, bz);
    yacht.rotation.y = rand() * Math.PI * 2;
    group.add(yacht);
  }

  // 13. Multi-Layer Dynamic Cloud Deck (High Cumulus + Low Coastal Mist Banks)
  const highCloudMat = new THREE.MeshStandardMaterial({
    color: 0xfff7ed,
    roughness: 0.95,
    metalness: 0.0,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
  });
  const lowCloudMat = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    roughness: 0.98,
    metalness: 0.0,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
  });

  // High cumulus layer (34 clouds)
  for (let i = 0; i < 34; i++) {
    const cloud = new THREE.Group();
    const puffs = 3 + Math.floor(rand() * 3);
    for (let p = 0; p < puffs; p++) {
      const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(12 + rand() * 12, 1), highCloudMat);
      puff.scale.set(1.45, 0.56, 1.18);
      puff.position.set((p - 1.5) * 14, (rand() - 0.5) * 4, (rand() - 0.5) * 10);
      cloud.add(puff);
    }
    const baseScale = 0.85 + rand() * 0.45;
    cloud.scale.setScalar(baseScale);
    cloud.position.set((rand() - 0.5) * 1800, 152 + rand() * 88, (rand() - 0.5) * 1800);
    group.add(cloud);
    clouds.push({
      group: cloud,
      layer: 'high',
      baseScale,
      driftSpeed: 2.2 + (i % 5) * 0.65,
    });
  }

  // Low-altitude coastal mist / overcast layer (26 softer clouds players can weave through!)
  for (let i = 0; i < 26; i++) {
    const cloud = new THREE.Group();
    const puffs = 2 + Math.floor(rand() * 3);
    for (let p = 0; p < puffs; p++) {
      const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(14 + rand() * 11, 1), lowCloudMat);
      puff.scale.set(1.75, 0.42, 1.45);
      puff.position.set((p - 1) * 16, (rand() - 0.5) * 3, (rand() - 0.5) * 12);
      cloud.add(puff);
    }
    const baseScale = 0.8 + rand() * 0.5;
    cloud.scale.setScalar(baseScale);
    cloud.position.set((rand() - 0.5) * 1450, 74 + rand() * 68, (rand() - 0.5) * 1450);
    cloud.visible = false;
    group.add(cloud);
    clouds.push({
      group: cloud,
      layer: 'low',
      baseScale,
      driftSpeed: 3.4 + (i % 4) * 0.8,
    });
  }

  const clearOceanColor = new THREE.Color();
  const stormOceanColor = new THREE.Color();
  const clearCloudColor = new THREE.Color();
  const stormCloudColor = new THREE.Color();

  const updateWeatherVisuals = (tod: TimeOfDay, cloudDensity: number, rainIntensity: number) => {
    const density = THREE.MathUtils.clamp(cloudDensity, 0, 1);
    const rain = THREE.MathUtils.clamp(rainIntensity, 0, 1);

    if (tod === 'sunset') {
      clearOceanColor.setHex(0x0b6c85);
      stormOceanColor.setHex(0x1e3a4c);
      clearCloudColor.setHex(0xffdfd0);
      stormCloudColor.setHex(0x6b6070);
      skyUniforms.uOvercastColor.value.setHex(0x6c6576);
    } else if (tod === 'noon') {
      clearOceanColor.setHex(0x0284c7);
      stormOceanColor.setHex(0x284b63);
      clearCloudColor.setHex(0xffffff);
      stormCloudColor.setHex(0x7c8a99);
      skyUniforms.uOvercastColor.value.setHex(0x7a8ca0);
    } else {
      clearOceanColor.setHex(0x091c36);
      stormOceanColor.setHex(0x07101f);
      clearCloudColor.setHex(0x334155);
      stormCloudColor.setHex(0x1e293b);
      skyUniforms.uOvercastColor.value.setHex(0x0c1322);
    }

    const overcastMix = THREE.MathUtils.clamp((density - 0.18) * 0.9 + rain * 0.25, 0, 0.92);
    skyUniforms.uOvercastMix.value = overcastMix;

    oceanMaterial.color.copy(clearOceanColor).lerp(stormOceanColor, density * 0.65 + rain * 0.35);
    oceanMaterial.roughness = THREE.MathUtils.lerp(0.14, 0.32, rain);
    oceanUniforms.uWaveAmp.value = 1.0 + density * 0.45 + rain * 0.9;
    oceanUniforms.uSunStrength.value = (tod === 'night' ? 0.55 : 1.0) * (1.0 - overcastMix * 0.78);

    highCloudMat.color.copy(clearCloudColor).lerp(stormCloudColor, density * 0.72 + rain * 0.28);
    highCloudMat.opacity = THREE.MathUtils.lerp(0.68, 0.94, density);

    lowCloudMat.color.copy(clearCloudColor).lerp(stormCloudColor, 0.45 + density * 0.4 + rain * 0.15);
    const lowOpacity = THREE.MathUtils.clamp((density - 0.22) * 0.72, 0, 0.54);
    lowCloudMat.opacity = lowOpacity;

    const showLow = lowOpacity > 0.02;
    const highScaleBoost = 0.82 + density * 0.65;
    const lowScaleBoost = 0.75 + density * 0.58;

    for (let i = 0; i < clouds.length; i++) {
      const entry = clouds[i];
      if (entry.layer === 'high') {
        entry.group.scale.setScalar(entry.baseScale * highScaleBoost);
      } else {
        entry.group.visible = showLow;
        if (showLow) {
          entry.group.scale.setScalar(entry.baseScale * lowScaleBoost);
        }
      }
    }
  };

  const updateTheme = (tod: TimeOfDay) => {
    const isNight = tod === 'night';
    const isSunset = tod === 'sunset';

    glassMat.map = isNight ? nightGlassTex : dayGlassTex;
    pastelMat.map = isNight ? nightPastelTex : dayPastelTex;
    concreteMat.map = isNight ? nightConcreteTex : dayConcreteTex;

    glassMat.emissive.setHex(isNight ? 0x1b2b48 : 0x000000);
    glassMat.emissiveIntensity = isNight ? 0.9 : 0;
    pastelMat.emissive.setHex(isNight ? 0x2e2130 : 0x000000);
    pastelMat.emissiveIntensity = isNight ? 0.72 : 0;
    concreteMat.emissive.setHex(isNight ? 0x1c202a : 0x000000);
    concreteMat.emissiveIntensity = isNight ? 0.58 : 0;

    glassMat.needsUpdate = true;
    pastelMat.needsUpdate = true;
    concreteMat.needsUpdate = true;

    // Sky Dome + Ocean Sun Path + Vice City Neon Intensities
    if (isSunset) {
      skyUniforms.uZenithColor.value.setHex(0x1f194e);
      skyUniforms.uMidColor.value.setHex(0xd44b7a);
      skyUniforms.uHorizonColor.value.setHex(0xffb163);
      skyUniforms.uSunDir.value.set(320, 125, -240).normalize();
      skyUniforms.uSunColor.value.setHex(0xffda8f);
      skyUniforms.uStarStrength.value = 0.0;
      oceanUniforms.uSunDir.value.copy(skyUniforms.uSunDir.value);
      oceanUniforms.uSunColor.value.setHex(0xffcb77);
    } else if (tod === 'noon') {
      skyUniforms.uZenithColor.value.setHex(0x1655b0);
      skyUniforms.uMidColor.value.setHex(0x4eaef2);
      skyUniforms.uHorizonColor.value.setHex(0xd4eeff);
      skyUniforms.uSunDir.value.set(160, 380, 120).normalize();
      skyUniforms.uSunColor.value.setHex(0xfff7dd);
      skyUniforms.uStarStrength.value = 0.0;
      oceanUniforms.uSunDir.value.copy(skyUniforms.uSunDir.value);
      oceanUniforms.uSunColor.value.setHex(0xffffff);
    } else {
      skyUniforms.uZenithColor.value.setHex(0x040712);
      skyUniforms.uMidColor.value.setHex(0x0e1836);
      skyUniforms.uHorizonColor.value.setHex(0x281948);
      skyUniforms.uSunDir.value.set(-220, 220, -180).normalize();
      skyUniforms.uSunColor.value.setHex(0x9ec5ff);
      skyUniforms.uStarStrength.value = 1.0;
      oceanUniforms.uSunDir.value.copy(skyUniforms.uSunDir.value);
      oceanUniforms.uSunColor.value.setHex(0x93c5fd);
    }

    const neonIntensity = isNight ? 2.65 : isSunset ? 1.55 : 0.28;
    neonPinkMat.emissiveIntensity = neonIntensity;
    neonCyanMat.emissiveIntensity = neonIntensity;
    neonGoldMat.emissiveIntensity = neonIntensity * 0.9;
    ferrisOuterRimMat.emissiveIntensity = isNight ? 2.8 : isSunset ? 1.85 : 0.45;
    ferrisInnerRimMat.emissiveIntensity = isNight ? 2.8 : isSunset ? 1.85 : 0.45;
    gondolaMat.emissiveIntensity = isNight ? 1.8 : isSunset ? 1.15 : 0.2;
    lampGlobeMat.emissiveIntensity = isNight ? 2.6 : isSunset ? 1.7 : 0.25;
    pierStringMat.emissiveIntensity = isNight ? 2.6 : isSunset ? 1.8 : 0.25;

    const beamOpacity = isNight ? 0.12 : isSunset ? 0.065 : 0.0;
    for (const sm of searchlightMats) {
      sm.opacity = beamOpacity;
      sm.visible = beamOpacity > 0.005;
    }

    const bbIntensity = isNight ? 0.95 : isSunset ? 0.52 : 0.14;
    for (const bm of billboardMats) {
      bm.emissiveIntensity = bbIntensity;
    }

    trafficMat.emissiveIntensity = isNight ? 2.4 : isSunset ? 1.55 : 0.45;
    rwyEdgeMat.emissiveIntensity = isNight ? 2.8 : isSunset ? 2.0 : 0.7;
    rwyGreenMat.emissiveIntensity = isNight ? 3.0 : isSunset ? 2.2 : 0.85;
    rwyRedMat.emissiveIntensity = isNight ? 3.0 : isSunset ? 2.2 : 0.85;

    updateWeatherVisuals(tod, 0.2, 0);
  };

  const trafficDummy = new THREE.Object3D();

  const stepVisuals = (cameraPos: THREE.Vector3, elapsed: number) => {
    // Keep Sky Dome locked around camera so horizon never clips
    skyDome.position.copy(cameraPos);
    skyUniforms.uTime.value = elapsed;

    // Spin Solara Neon Ferris Wheel & sweep downtown nightclub sky searchlights (zero allocations)
    ferrisWheelGroup.rotation.z = elapsed * 0.22;
    for (let i = 0; i < searchlightPivots.length; i++) {
      const sl = searchlightPivots[i];
      sl.pivot.rotation.x = Math.sin(elapsed * sl.speed + sl.phase) * 0.36;
      sl.pivot.rotation.z = Math.cos(elapsed * sl.speed * 0.78 + sl.phase) * 0.34;
    }

    // Update moving downtown street traffic cleanly (zero allocations)
    for (let i = 0; i < trafficCars.length; i++) {
      const car = trafficCars[i];
      const span = car.maxCoord - car.minCoord;
      const raw = (car.offset + elapsed * car.speed) % span;
      const coord = car.dir === 1 ? car.minCoord + raw : car.maxCoord - raw;
      if (car.axis === 'z') {
        trafficDummy.position.set(car.lanePos, 5.75, coord);
        trafficDummy.rotation.set(0, 0, 0);
      } else {
        trafficDummy.position.set(coord, 5.75, car.lanePos);
        trafficDummy.rotation.set(0, Math.PI / 2, 0);
      }
      trafficDummy.scale.set(1, 1, 1);
      trafficDummy.updateMatrix();
      trafficInst.setMatrixAt(i, trafficDummy.matrix);
    }
    trafficInst.instanceMatrix.needsUpdate = true;
  };

  return {
    group,
    oceanMaterial,
    oceanUniforms,
    obstacles,
    jammerGates,
    clouds,
    bridgeCenter,
    towerBuzzPoints: [
      { position: new THREE.Vector3(-258, ctY + 34, 148), label: 'CONTROL TOWER BUZZ' },
      { position: new THREE.Vector3(radioMastX, radioMastY + 52, radioMastZ), label: 'RADIO MAST BUZZ' },
      { position: new THREE.Vector3(98, 145, -14), label: 'SOLARA SPIRE BUZZ' },
    ],
    updateTheme,
    updateWeatherVisuals,
    stepVisuals,
  };
}
