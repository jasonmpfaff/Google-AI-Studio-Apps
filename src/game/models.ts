import * as THREE from 'three';
import { AIRCRAFT_MAP } from './aircraftDefs';
import { createAircraftHullTexture } from './textures';
import type { AircraftId } from './types';

export interface AircraftRig {
  group: THREE.Group;
  propellers: THREE.Object3D[];
  afterburners: THREE.Mesh[];
  wingtipOffsets: [THREE.Vector3, THREE.Vector3];
  muzzleOffsets: [THREE.Vector3, THREE.Vector3];
}

export interface PoliceChopperRig {
  group: THREE.Group;
  mainRotor: THREE.Object3D;
  tailRotor: THREE.Object3D;
  redBeacon: THREE.Mesh;
  blueBeacon: THREE.Mesh;
}

export interface InterceptorJetRig {
  group: THREE.Group;
  afterburner: THREE.Mesh;
}

function makeMat(
  color: number,
  roughness: number,
  metalness: number,
  emissive = 0x000000,
  emissiveIntensity = 0,
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    emissive,
    emissiveIntensity,
  });
}

function makeCanopyMat(): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: 0x0b1a30,
    roughness: 0.05,
    metalness: 0.32,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    reflectivity: 1.0,
  });
}

function makeClearcoatPaint(color: number, roughness: number, metalness: number): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color,
    map: createAircraftHullTexture(),
    roughness,
    metalness,
    clearcoat: 0.88,
    clearcoatRoughness: 0.12,
    reflectivity: 0.9,
  });
}

function createPropeller(radius: number, bladeCount = 2): THREE.Group {
  const prop = new THREE.Group();
  const hub = new THREE.Mesh(
    new THREE.ConeGeometry(0.18, 0.42, 10),
    makeMat(0xd1d5db, 0.22, 0.85),
  );
  hub.rotation.x = -Math.PI / 2;
  prop.add(hub);

  const bladeMat = makeMat(0x1f2937, 0.45, 0.3);
  const tipMat = makeMat(0xfacc15, 0.35, 0.2);

  for (let i = 0; i < bladeCount; i++) {
    const angle = (i / bladeCount) * Math.PI * 2;
    const holder = new THREE.Group();
    holder.rotation.z = angle;

    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.16, radius, 0.04), bladeMat);
    blade.position.y = radius * 0.5;
    holder.add(blade);

    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.17, radius * 0.16, 0.045), tipMat);
    tip.position.y = radius * 0.92;
    holder.add(tip);

    prop.add(holder);
  }

  // Faint blur disc
  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(radius * 0.96, 18),
    new THREE.MeshBasicMaterial({
      color: 0xe2e8f0,
      transparent: true,
      opacity: 0.14,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  prop.add(disc);
  return prop;
}

function addNavLights(group: THREE.Group, leftPos: THREE.Vector3, rightPos: THREE.Vector3): void {
  const redLight = new THREE.Mesh(
    new THREE.SphereGeometry(0.13, 8, 8),
    makeMat(0xff2a2a, 0.2, 0.1, 0xff2a2a, 2.2),
  );
  redLight.position.copy(leftPos);
  group.add(redLight);

  const greenLight = new THREE.Mesh(
    new THREE.SphereGeometry(0.13, 8, 8),
    makeMat(0x22ff66, 0.2, 0.1, 0x22ff66, 2.2),
  );
  greenLight.position.copy(rightPos);
  group.add(greenLight);
}

/**
 * All aircraft face along -Z in local space (standard Three.js forward).
 */
export function buildPlayerAircraft(id: AircraftId): AircraftRig {
  const spec = AIRCRAFT_MAP[id];
  const group = new THREE.Group();
  const propellers: THREE.Object3D[] = [];
  const afterburners: THREE.Mesh[] = [];

  const bodyMat = makeClearcoatPaint(spec.primaryColor, 0.26, 0.42);
  const accentMat = makeClearcoatPaint(spec.accentColor, 0.22, 0.54);
  const trimMat = makeMat(spec.trimColor, 0.5, 0.68);
  const metalMat = makeMat(0xe2e8f0, 0.16, 0.92);
  const canopyMat = makeCanopyMat();

  if (id === 'dodo') {
    // Primary fuselage
    const fuselage = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.1, 5.2), bodyMat);
    fuselage.castShadow = true;
    group.add(fuselage);

    // Tapered nose cowling
    const nose = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.62, 1.3, 12), accentMat);
    nose.rotation.x = Math.PI / 2;
    nose.position.set(0, -0.04, -3.15);
    nose.castShadow = true;
    group.add(nose);

    // Tapered rear tailboom
    const tailBoom = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.55, 2.2, 10), bodyMat);
    tailBoom.rotation.x = Math.PI / 2;
    tailBoom.position.set(0, 0.08, 3.5);
    group.add(tailBoom);

    // Racing stripe along flanks
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.22, 5.0), accentMat);
    stripe.position.set(0, -0.05, 0.1);
    group.add(stripe);

    // High-mounted Bush Wing
    const wing = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.18, 1.55), bodyMat);
    wing.position.set(0, 0.72, -0.4);
    wing.castShadow = true;
    group.add(wing);

    // Wingtip accents
    for (const side of [-1, 1]) {
      const tip = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.2, 1.56), accentMat);
      tip.position.set(side * 4.35, 0.72, -0.4);
      group.add(tip);

      // Wing struts
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 2.2, 6), trimMat);
      strut.position.set(side * 1.4, -0.02, -0.4);
      strut.rotation.z = side * -0.78;
      group.add(strut);
    }

    // Cabin windshield
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.65, 1.65), canopyMat);
    canopy.position.set(0, 0.42, -0.85);
    group.add(canopy);

    // Tail fin & horizontal stabilizer
    const vStab = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.45, 1.2), accentMat);
    vStab.position.set(0, 0.85, 4.1);
    group.add(vStab);

    const hStab = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.12, 0.85), bodyMat);
    hStab.position.set(0, 0.28, 4.15);
    group.add(hStab);

    // Bush landing gear wheels
    for (const side of [-1, 1]) {
      const gearLeg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.8, 0.14), trimMat);
      gearLeg.position.set(side * 0.75, -0.85, -1.1);
      gearLeg.rotation.z = side * 0.35;
      group.add(gearLeg);

      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.22, 12), trimMat);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(side * 0.98, -1.2, -1.1);
      group.add(wheel);
    }

    const prop = createPropeller(1.25, 2);
    prop.position.set(0, -0.04, -3.88);
    group.add(prop);
    propellers.push(prop);

    const leftTip = new THREE.Vector3(-4.65, 0.72, -0.4);
    const rightTip = new THREE.Vector3(4.65, 0.72, -0.4);
    addNavLights(group, leftTip, rightTip);

    return {
      group,
      propellers,
      afterburners,
      wingtipOffsets: [leftTip, rightTip],
      muzzleOffsets: [new THREE.Vector3(-1.3, 0.55, -1.6), new THREE.Vector3(1.3, 0.55, -1.6)],
    };
  }

  if (id === 'maverick') {
    // Sleek stunt aerobatic racer fuselage
    const fuselage = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.58, 5.8, 12), bodyMat);
    fuselage.rotation.x = Math.PI / 2;
    fuselage.castShadow = true;
    group.add(fuselage);

    const noseCone = new THREE.Mesh(new THREE.ConeGeometry(0.44, 1.25, 12), accentMat);
    noseCone.rotation.x = -Math.PI / 2;
    noseCone.position.set(0, 0, -3.5);
    group.add(noseCone);

    const tailCone = new THREE.Mesh(new THREE.ConeGeometry(0.56, 2.0, 10), bodyMat);
    tailCone.rotation.x = Math.PI / 2;
    tailCone.position.set(0, 0.04, 3.85);
    group.add(tailCone);

    // Bubble canopy
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.52, 14, 10), canopyMat);
    canopy.scale.set(0.88, 0.78, 2.2);
    canopy.position.set(0, 0.46, 0.25);
    group.add(canopy);

    // Swept mid-low aerobatic wings
    const wingShape = new THREE.Shape();
    wingShape.moveTo(-4.4, -0.35);
    wingShape.lineTo(-0.5, -0.95);
    wingShape.lineTo(0.5, -0.95);
    wingShape.lineTo(4.4, -0.35);
    wingShape.lineTo(4.3, 0.45);
    wingShape.lineTo(-4.3, 0.45);
    wingShape.closePath();

    const wingGeo = new THREE.ExtrudeGeometry(wingShape, {
      depth: 0.16,
      bevelEnabled: true,
      bevelSize: 0.04,
      bevelThickness: 0.04,
      bevelSegments: 2,
    });
    wingGeo.rotateX(Math.PI / 2);
    const mainWing = new THREE.Mesh(wingGeo, bodyMat);
    mainWing.position.set(0, -0.02, -0.55);
    mainWing.castShadow = true;
    group.add(mainWing);

    // Black check stripes on wings
    for (const side of [-1, 1]) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.22, 0.95), accentMat);
      band.position.set(side * 2.8, -0.06, -0.55);
      group.add(band);

      // Wheel spats
      const spat = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 0.65, 6, 8), accentMat);
      spat.rotation.x = Math.PI / 2;
      spat.position.set(side * 0.92, -0.95, -1.2);
      group.add(spat);

      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.75, 0.2), trimMat);
      strut.position.set(side * 0.68, -0.58, -1.2);
      strut.rotation.z = side * 0.42;
      group.add(strut);
    }

    // Tail surfaces
    const vStab = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.5, 1.25), accentMat);
    vStab.position.set(0, 0.78, 3.85);
    vStab.rotation.x = -0.18;
    group.add(vStab);

    const hStab = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.12, 0.8), trimMat);
    hStab.position.set(0, 0.16, 3.9);
    group.add(hStab);

    const prop = createPropeller(1.32, 3);
    prop.position.set(0, 0, -4.18);
    group.add(prop);
    propellers.push(prop);

    const leftTip = new THREE.Vector3(-4.4, -0.02, -0.55);
    const rightTip = new THREE.Vector3(4.4, -0.02, -0.55);
    addNavLights(group, leftTip, rightTip);

    return {
      group,
      propellers,
      afterburners,
      wingtipOffsets: [leftTip, rightTip],
      muzzleOffsets: [new THREE.Vector3(-1.5, -0.1, -1.5), new THREE.Vector3(1.5, -0.1, -1.5)],
    };
  }

  if (id === 'hydra') {
    // Supersonic Fighter Jet (Hydra-X)
    const fuselage = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.92, 6.8), bodyMat);
    fuselage.castShadow = true;
    group.add(fuselage);

    // Sharp needle nose radome
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.68, 3.1, 10), trimMat);
    nose.rotation.x = -Math.PI / 2;
    nose.position.set(0, -0.02, -4.9);
    nose.castShadow = true;
    group.add(nose);

    // Side air intakes
    for (const side of [-1, 1]) {
      const intake = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.68, 3.4), trimMat);
      intake.position.set(side * 0.92, -0.06, -0.2);
      group.add(intake);

      const intakeRim = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.72, 0.25), accentMat);
      intakeRim.position.set(side * 0.92, -0.06, -1.9);
      group.add(intakeRim);
    }

    // Swept delta wings (ExtrudeGeometry)
    const deltaShape = new THREE.Shape();
    deltaShape.moveTo(0, -2.1);
    deltaShape.lineTo(5.1, 1.8);
    deltaShape.lineTo(5.1, 2.55);
    deltaShape.lineTo(0.8, 1.9);
    deltaShape.lineTo(-0.8, 1.9);
    deltaShape.lineTo(-5.1, 2.55);
    deltaShape.lineTo(-5.1, 1.8);
    deltaShape.closePath();

    const deltaGeo = new THREE.ExtrudeGeometry(deltaShape, {
      depth: 0.14,
      bevelEnabled: true,
      bevelSize: 0.04,
      bevelThickness: 0.04,
      bevelSegments: 2,
    });
    deltaGeo.rotateX(Math.PI / 2);
    const deltaWing = new THREE.Mesh(deltaGeo, bodyMat);
    deltaWing.position.set(0, -0.06, 0.2);
    deltaWing.castShadow = true;
    group.add(deltaWing);

    // Forward canards
    const canard = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.1, 0.65), accentMat);
    canard.position.set(0, 0.02, -2.5);
    group.add(canard);

    // Gold-tinted stealth fighter canopy
    const jetCanopy = new THREE.Mesh(
      new THREE.SphereGeometry(0.58, 16, 12),
      new THREE.MeshPhysicalMaterial({
        color: 0x38bdf8,
        roughness: 0.05,
        metalness: 0.35,
        clearcoat: 1.0,
      }),
    );
    jetCanopy.scale.set(0.95, 0.68, 2.55);
    jetCanopy.position.set(0, 0.48, -1.55);
    group.add(jetCanopy);

    // Twin canted vertical tail fins
    for (const side of [-1, 1]) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.75, 1.65), accentMat);
      fin.position.set(side * 0.95, 0.82, 2.6);
      fin.rotation.z = side * -0.26;
      fin.castShadow = true;
      group.add(fin);

      // Wingtip missile rails
      const missileBody = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 1.75, 8), metalMat);
      missileBody.rotation.x = Math.PI / 2;
      missileBody.position.set(side * 5.05, -0.1, 2.1);
      group.add(missileBody);

      // Twin exhaust nozzles + glowing afterburners
      const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.45, 0.8, 12), trimMat);
      nozzle.rotation.x = Math.PI / 2;
      nozzle.position.set(side * 0.48, -0.04, 3.6);
      group.add(nozzle);

      const burner = new THREE.Mesh(
        new THREE.ConeGeometry(0.36, 2.2, 12),
        new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.88,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      burner.rotation.x = Math.PI / 2;
      burner.position.set(side * 0.48, -0.04, 4.85);
      const innerFlame = new THREE.Mesh(
        new THREE.ConeGeometry(0.18, 1.35, 10),
        new THREE.MeshBasicMaterial({
          color: 0xfff7ed,
          transparent: true,
          opacity: 0.95,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      innerFlame.position.set(0, -0.25, 0);
      burner.add(innerFlame);
      group.add(burner);
      afterburners.push(burner);
    }

    const leftTip = new THREE.Vector3(-5.1, -0.06, 2.25);
    const rightTip = new THREE.Vector3(5.1, -0.06, 2.25);
    addNavLights(group, leftTip, rightTip);

    return {
      group,
      propellers,
      afterburners,
      wingtipOffsets: [leftTip, rightTip],
      muzzleOffsets: [new THREE.Vector3(-1.1, -0.15, -2.5), new THREE.Vector3(1.1, -0.15, -2.5)],
    };
  }

  // Heavy Twin-Prop Smuggler ('hauler')
  const cargoHull = new THREE.Mesh(new THREE.BoxGeometry(2.15, 1.85, 6.8), bodyMat);
  cargoHull.castShadow = true;
  group.add(cargoHull);

  const cargoStripe = new THREE.Mesh(new THREE.BoxGeometry(2.22, 0.34, 6.6), accentMat);
  cargoStripe.position.set(0, 0.05, 0);
  group.add(cargoStripe);

  const nose = new THREE.Mesh(new THREE.SphereGeometry(1.02, 12, 10), bodyMat);
  nose.scale.set(1.0, 0.85, 1.4);
  nose.position.set(0, -0.08, -3.55);
  group.add(nose);

  const cockpit = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.72, 1.35), canopyMat);
  cockpit.position.set(0, 0.56, -2.95);
  group.add(cockpit);

  const tailRamp = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.1, 2.4), trimMat);
  tailRamp.position.set(0, 0.28, 4.2);
  tailRamp.rotation.x = 0.22;
  group.add(tailRamp);

  // Broad high cargo wing
  const wing = new THREE.Mesh(new THREE.BoxGeometry(11.6, 0.28, 2.15), accentMat);
  wing.position.set(0, 0.88, -0.5);
  wing.castShadow = true;
  group.add(wing);

  // Twin engine nacelles + spinning props
  for (const side of [-1, 1]) {
    const nacelle = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.5, 2.4, 12), trimMat);
    nacelle.rotation.x = Math.PI / 2;
    nacelle.position.set(side * 2.8, 0.58, -1.1);
    nacelle.castShadow = true;
    group.add(nacelle);

    const prop = createPropeller(1.42, 3);
    prop.position.set(side * 2.8, 0.58, -2.35);
    group.add(prop);
    propellers.push(prop);
  }

  // Tall T-tail
  const vStab = new THREE.Mesh(new THREE.BoxGeometry(0.24, 2.45, 1.65), bodyMat);
  vStab.position.set(0, 1.85, 4.9);
  group.add(vStab);

  const hStab = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.18, 1.05), accentMat);
  hStab.position.set(0, 2.95, 5.1);
  group.add(hStab);

  const leftTip = new THREE.Vector3(-5.8, 0.88, -0.5);
  const rightTip = new THREE.Vector3(5.8, 0.88, -0.5);
  addNavLights(group, leftTip, rightTip);

  return {
    group,
    propellers,
    afterburners,
    wingtipOffsets: [leftTip, rightTip],
    muzzleOffsets: [new THREE.Vector3(-1.25, -0.35, -3.7), new THREE.Vector3(1.25, -0.35, -3.7)],
  };
}

export function buildPoliceChopper(): PoliceChopperRig {
  const group = new THREE.Group();
  const darkMat = makeMat(0x111827, 0.35, 0.45);
  const whiteMat = makeMat(0xf8fafc, 0.32, 0.25);
  const metalMat = makeMat(0x94a3b8, 0.25, 0.8);
  const canopyMat = makeCanopyMat();

  const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.7, 3.8), darkMat);
  cabin.castShadow = true;
  group.add(cabin);

  const whiteBand = new THREE.Mesh(new THREE.BoxGeometry(2.18, 0.58, 3.3), whiteMat);
  whiteBand.position.set(0, -0.08, 0);
  group.add(whiteBand);

  const glass = new THREE.Mesh(new THREE.SphereGeometry(1.12, 12, 10), canopyMat);
  glass.scale.set(0.95, 0.78, 1.25);
  glass.position.set(0, 0.22, -1.75);
  group.add(glass);

  const tailBoom = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.52, 4.8), darkMat);
  tailBoom.position.set(0, 0.25, 3.8);
  group.add(tailBoom);

  const tailFin = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.45, 0.9), whiteMat);
  tailFin.position.set(0, 0.68, 5.95);
  group.add(tailFin);

  // Skids
  for (const side of [-1, 1]) {
    const skid = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 4.2, 8), metalMat);
    skid.rotation.x = Math.PI / 2;
    skid.position.set(side * 1.05, -1.35, -0.2);
    group.add(skid);

    const legA = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.72, 0.12), metalMat);
    legA.position.set(side * 0.85, -1.0, -1.0);
    legA.rotation.z = side * 0.28;
    group.add(legA);

    const legB = legA.clone();
    legB.position.z = 0.8;
    group.add(legB);
  }

  // Main rotor mast + blades
  const mainRotor = new THREE.Group();
  mainRotor.position.set(0, 1.25, -0.1);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 0.65, 8), metalMat);
  mast.position.y = -0.25;
  mainRotor.add(mast);

  const bladeMat = makeMat(0x1f2937, 0.4, 0.5);
  const blade1 = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.07, 0.34), bladeMat);
  const blade2 = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.07, 8.6), bladeMat);
  mainRotor.add(blade1, blade2);
  group.add(mainRotor);

  // Tail rotor
  const tailRotor = new THREE.Group();
  tailRotor.position.set(0.32, 0.68, 5.95);
  const tBlade = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.55, 0.18), whiteMat);
  tailRotor.add(tBlade);
  group.add(tailRotor);

  // Police flashing red/blue beacons
  const redBeacon = new THREE.Mesh(
    new THREE.BoxGeometry(0.55, 0.3, 0.45),
    makeMat(0xff2233, 0.2, 0.1, 0xff2233, 3.2),
  );
  redBeacon.position.set(-0.55, -0.92, -1.65);
  group.add(redBeacon);

  const blueBeacon = new THREE.Mesh(
    new THREE.BoxGeometry(0.55, 0.3, 0.45),
    makeMat(0x2288ff, 0.2, 0.1, 0x2288ff, 3.2),
  );
  blueBeacon.position.set(0.55, -0.92, -1.65);
  group.add(blueBeacon);

  // Iconic GTA LSPD Chopper Volumetric Searchlight Cone
  const searchCone = new THREE.Mesh(
    new THREE.ConeGeometry(7.2, 34, 16, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.12,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  searchCone.position.set(0, -15.5, -10.5);
  searchCone.rotation.x = 0.48;
  group.add(searchCone);

  return { group, mainRotor, tailRotor, redBeacon, blueBeacon };
}

export function buildInterceptorJet(): InterceptorJetRig {
  const group = new THREE.Group();
  const hullMat = makeMat(0x334155, 0.38, 0.62);
  const stripeMat = makeMat(0xdc2626, 0.3, 0.4);
  const canopyMat = makeCanopyMat();

  const body = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.8, 6.2), hullMat);
  group.add(body);

  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.62, 2.8, 10), hullMat);
  nose.rotation.x = -Math.PI / 2;
  nose.position.set(0, 0, -4.4);
  group.add(nose);

  const wing = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.14, 2.2), hullMat);
  wing.position.set(0, -0.05, 0.5);
  group.add(wing);

  const stripe = new THREE.Mesh(new THREE.BoxGeometry(8.85, 0.16, 0.45), stripeMat);
  stripe.position.set(0, -0.05, 0.8);
  group.add(stripe);

  const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.52, 10, 8), canopyMat);
  canopy.scale.set(0.9, 0.7, 2.1);
  canopy.position.set(0, 0.42, -1.2);
  group.add(canopy);

  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.65, 1.5), stripeMat);
  fin.position.set(0, 0.85, 2.4);
  group.add(fin);

  const afterburner = new THREE.Mesh(
    new THREE.ConeGeometry(0.4, 2.1, 10),
    new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.9 }),
  );
  afterburner.rotation.x = Math.PI / 2;
  afterburner.position.set(0, 0, 4.1);
  group.add(afterburner);

  return { group, afterburner };
}

export function buildCargoBlimp(): THREE.Group {
  const group = new THREE.Group();
  const hullMat = makeMat(0xf59e0b, 0.48, 0.18);
  const stripeMat = makeMat(0x0f172a, 0.4, 0.35);
  const redMat = makeMat(0xef4444, 0.35, 0.3, 0xef4444, 0.5);

  const balloon = new THREE.Mesh(new THREE.SphereGeometry(7.2, 20, 14), hullMat);
  balloon.scale.set(1.0, 0.92, 2.45);
  group.add(balloon);

  const band = new THREE.Mesh(new THREE.CylinderGeometry(7.3, 7.3, 4.8, 20, 1, true), stripeMat);
  band.rotation.x = Math.PI / 2;
  group.add(band);

  const gondola = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.1, 6.2), stripeMat);
  gondola.position.set(0, -7.2, 0);
  group.add(gondola);

  // Tail stabilizer fins
  const vFin = new THREE.Mesh(new THREE.BoxGeometry(0.35, 11.5, 4.2), redMat);
  vFin.position.set(0, 0, 14.5);
  group.add(vFin);

  const hFin = new THREE.Mesh(new THREE.BoxGeometry(11.5, 0.35, 4.2), redMat);
  hFin.position.set(0, 0, 14.5);
  group.add(hFin);

  return group;
}

export function buildSuspensionBridge(): THREE.Group {
  const group = new THREE.Group();
  const steelMat = makeMat(0xd9483b, 0.42, 0.58);
  const deckMat = makeMat(0x334155, 0.78, 0.15);
  const cableMat = makeMat(0xe2e8f0, 0.35, 0.75);
  const stripeMat = makeMat(0xf59e0b, 0.5, 0.1);

  // Main road deck (spans along Z from -130 to +130, clearance at y = 26)
  const deck = new THREE.Mesh(new THREE.BoxGeometry(18, 2.2, 260), deckMat);
  deck.position.set(0, 26, 0);
  deck.receiveShadow = true;
  deck.castShadow = true;
  group.add(deck);

  const centerLine = new THREE.Mesh(new THREE.BoxGeometry(0.6, 2.3, 256), stripeMat);
  centerLine.position.set(0, 26.06, 0);
  group.add(centerLine);

  // Two monumental bridge towers
  for (const tz of [-52, 52]) {
    for (const tx of [-9.2, 9.2]) {
      const pylon = new THREE.Mesh(new THREE.BoxGeometry(2.8, 72, 3.2), steelMat);
      pylon.position.set(tx, 34, tz);
      pylon.castShadow = true;
      group.add(pylon);

      // Red aviation warning light atop each tower
      const beacon = new THREE.Mesh(
        new THREE.SphereGeometry(0.95, 8, 8),
        makeMat(0xff2233, 0.2, 0.1, 0xff2233, 3.0),
      );
      beacon.position.set(tx, 71, tz);
      group.add(beacon);
    }

    // Crossbeams
    const topBeam = new THREE.Mesh(new THREE.BoxGeometry(21, 3.0, 2.6), steelMat);
    topBeam.position.set(0, 64, tz);
    group.add(topBeam);

    const midBeam = new THREE.Mesh(new THREE.BoxGeometry(21, 2.6, 2.6), steelMat);
    midBeam.position.set(0, 44, tz);
    group.add(midBeam);
  }

  // Sweeping suspension cables using TubeGeometry
  for (const tx of [-9.0, 9.0]) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(tx, 27, -126),
      new THREE.Vector3(tx, 68, -52),
      new THREE.Vector3(tx, 35, 0),
      new THREE.Vector3(tx, 68, 52),
      new THREE.Vector3(tx, 27, 126),
    ]);
    const cable = new THREE.Mesh(new THREE.TubeGeometry(curve, 36, 0.55, 6, false), cableMat);
    group.add(cable);

    // Vertical suspender cables
    for (let z = -105; z <= 105; z += 15) {
      if (Math.abs(Math.abs(z) - 52) < 6) continue;
      const t = (z + 126) / 252;
      const p = curve.getPoint(t);
      const height = Math.max(2, p.y - 26);
      const suspender = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, height, 5), cableMat);
      suspender.position.set(tx, 26 + height * 0.5, z);
      group.add(suspender);
    }
  }

  return group;
}

export function buildControlTower(): THREE.Group {
  const group = new THREE.Group();
  const concreteMat = makeMat(0xe2e8f0, 0.72, 0.1);
  const accentMat = makeMat(0xef4444, 0.45, 0.25);
  const glassMat = makeCanopyMat();

  const base = new THREE.Mesh(new THREE.BoxGeometry(10, 6, 10), concreteMat);
  base.position.y = 3;
  base.castShadow = true;
  group.add(base);

  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 4.2, 26, 8), concreteMat);
  shaft.position.y = 18;
  shaft.castShadow = true;
  group.add(shaft);

  const collar = new THREE.Mesh(new THREE.CylinderGeometry(5.6, 3.6, 2.8, 8), accentMat);
  collar.position.y = 31.5;
  group.add(collar);

  const cab = new THREE.Mesh(new THREE.CylinderGeometry(6.4, 5.4, 4.2, 8), glassMat);
  cab.position.y = 34.8;
  group.add(cab);

  const roof = new THREE.Mesh(new THREE.CylinderGeometry(6.8, 6.8, 1.1, 8), concreteMat);
  roof.position.y = 37.3;
  group.add(roof);

  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.35, 9, 6), accentMat);
  mast.position.y = 42;
  group.add(mast);

  const beacon = new THREE.Mesh(
    new THREE.SphereGeometry(0.75, 8, 8),
    makeMat(0xff3333, 0.2, 0.1, 0xff3333, 3.5),
  );
  beacon.position.y = 46.8;
  group.add(beacon);

  return group;
}

export function buildRadarDome(): THREE.Group {
  const group = new THREE.Group();
  const baseMat = makeMat(0x475569, 0.75, 0.22);
  const domeMat = makeMat(0xf1f5f9, 0.48, 0.12);
  const redMat = makeMat(0xdc2626, 0.35, 0.2, 0xdc2626, 2.2);

  const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(6.5, 8.2, 12, 10), baseMat);
  pedestal.position.y = 6;
  pedestal.castShadow = true;
  group.add(pedestal);

  const dome = new THREE.Mesh(new THREE.IcosahedronGeometry(7.2, 2), domeMat);
  dome.position.y = 15.8;
  dome.castShadow = true;
  group.add(dome);

  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.65, 8, 8), redMat);
  beacon.position.y = 23.6;
  group.add(beacon);

  return group;
}

export function buildSolaraSign(): THREE.Group {
  const group = new THREE.Group();
  const letters = 'SOLARA';
  const letterMat = makeMat(0xf8fafc, 0.42, 0.12);
  const strutMat = makeMat(0x64748b, 0.65, 0.5);

  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 1024, 256);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 185px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(letters, 512, 134);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;

  const signBoard = new THREE.Mesh(
    new THREE.PlaneGeometry(76, 19),
    new THREE.MeshStandardMaterial({
      map: tex,
      transparent: true,
      alphaTest: 0.4,
      roughness: 0.5,
      side: THREE.DoubleSide,
    }),
  );
  signBoard.position.y = 11.5;
  group.add(signBoard);

  // Support lattice poles behind the letters
  for (let i = -3; i <= 3; i++) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 16, 6), strutMat);
    pole.position.set(i * 10.5, 7, -1.2);
    group.add(pole);

    const footing = new THREE.Mesh(new THREE.BoxGeometry(1.8, 2.2, 1.8), letterMat);
    footing.position.set(i * 10.5, 1, -1.2);
    group.add(footing);
  }

  return group;
}
