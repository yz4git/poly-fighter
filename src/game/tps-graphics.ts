import * as THREE from "three";
import { createContactShadowMap } from "./tps-arena-surface";
import type { FighterRuntime } from "./fighter";
import type { HitEvent } from "./types";

export const TPS_GRAPHICS_PROFILE = Object.freeze({
  contactShadows: true,
  localRimLights: 2,
  impactWavePool: 8,
  attackTrailPool: 6,
  quickstepGhostPool: 4,
  skylineMonoliths: 8,
  floorAccentArcs: 12,
  toneMapping: "ACESFilmic",
  lowAtmospherePoints: 42,
  mediumAtmospherePoints: 72,
  highAtmospherePoints: 108,
});

export const TPS_IMPACT_FEEL_PROFILE = Object.freeze({
  sharedAttackerHitStop: true,
  lightHitStopTicks: 2,
  mediumHitStopTicks: 4,
  heavyHitStopTicks: 6,
  maxImpactWaves: 2,
  heavyExposurePunch: 0.14,
});

type GraphicsQuality = "LOW" | "MEDIUM" | "HIGH" | string;

type ImpactTier = 1 | 2 | 3;

interface ImpactWave {
  mesh: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  life: number;
  maxLife: number;
  baseOpacity: number;
}

interface AttackTrail {
  mesh: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>;
  life: number;
  maxLife: number;
}

interface GhostPulse {
  group: THREE.Group;
  material: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
}

function pointCount(quality: GraphicsQuality): number {
  if (quality === "LOW") return TPS_GRAPHICS_PROFILE.lowAtmospherePoints;
  if (quality === "HIGH") return TPS_GRAPHICS_PROFILE.highAtmospherePoints;
  return TPS_GRAPHICS_PROFILE.mediumAtmospherePoints;
}

function baseExposure(quality: GraphicsQuality): number {
  if (quality === "HIGH") return 1.12;
  if (quality === "LOW") return 1.02;
  return 1.08;
}

export function tpsImpactTier(moveId: string, power: number): ImpactTier {
  if (["power", "risingKick", "dashKick", "counter", "backfist"].includes(moveId) || power >= 1.6) return 3;
  if (["straight", "lowKick", "bodyBlow", "kick"].includes(moveId) || power >= 1.25) return 2;
  return 1;
}

function sharedHitStopForTier(tier: ImpactTier, blocked: boolean): number {
  if (blocked) return 1;
  if (tier === 3) return TPS_IMPACT_FEEL_PROFILE.heavyHitStopTicks;
  if (tier === 2) return TPS_IMPACT_FEEL_PROFILE.mediumHitStopTicks;
  return TPS_IMPACT_FEEL_PROFILE.lightHitStopTicks;
}

function horizontalDirection(from: THREE.Vector3, to: THREE.Vector3): THREE.Vector3 {
  const result = new THREE.Vector3(to.x - from.x, 0, to.z - from.z);
  return result.lengthSq() > 1e-8 ? result.normalize() : new THREE.Vector3(0, 0, 1);
}

export class TpsGraphicsDirector {
  readonly group = new THREE.Group();
  private readonly shadowGeometry = new THREE.CircleGeometry(0.78, 32);
  private readonly shadowMap = createContactShadowMap();
  private readonly p1ShadowMaterial = new THREE.MeshBasicMaterial({ color: 0x000000, map: this.shadowMap, transparent: true, opacity: 0.62, depthWrite: false, toneMapped: false });
  private readonly p2ShadowMaterial = this.p1ShadowMaterial.clone();
  private readonly p1Shadow = new THREE.Mesh(this.shadowGeometry, this.p1ShadowMaterial);
  private readonly p2Shadow = new THREE.Mesh(this.shadowGeometry, this.p2ShadowMaterial);
  private readonly playerGroundGeometry = new THREE.RingGeometry(0.53, 0.61, 40);
  private readonly playerGroundMaterial = new THREE.MeshBasicMaterial({
    color: 0xff5374,
    transparent: true,
    opacity: 0.18,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  private readonly playerGroundRing = new THREE.Mesh(this.playerGroundGeometry, this.playerGroundMaterial);
  private readonly arenaGlowGeometry: THREE.RingGeometry;
  private readonly arenaGlowMaterial = new THREE.MeshBasicMaterial({
    color: 0x38cfff,
    transparent: true,
    opacity: 0.11,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  private readonly arenaGlow: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private readonly centerGlowGeometry = new THREE.RingGeometry(1.05, 1.15, 56);
  private readonly centerGlowMaterial = new THREE.MeshBasicMaterial({
    color: 0x4ddcff,
    transparent: true,
    opacity: 0.08,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  private readonly centerGlow = new THREE.Mesh(this.centerGlowGeometry, this.centerGlowMaterial);
  private readonly floorCoreGeometry = new THREE.CircleGeometry(1.28, 56);
  private readonly floorCoreMaterial = new THREE.MeshPhysicalMaterial({
    color: 0x0a2036,
    emissive: 0x02101d,
    emissiveIntensity: 0.42,
    metalness: 0.34,
    roughness: 0.48,
    clearcoat: 0.34,
    clearcoatRoughness: 0.72,
  });
  private readonly floorCore = new THREE.Mesh(this.floorCoreGeometry, this.floorCoreMaterial);
  private readonly floorAccentMaterial = new THREE.MeshBasicMaterial({
    color: 0x3ccfff,
    transparent: true,
    opacity: 0.2,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  private readonly floorAccentGeometries: THREE.RingGeometry[] = [];
  private readonly p1Rim = new THREE.PointLight(0xff8ca3, 0.68, 5.8, 2);
  private readonly p2Rim = new THREE.PointLight(0x8edfff, 0.68, 5.8, 2);
  private readonly impactLight = new THREE.PointLight(0xffffff, 0, 4.2, 2);
  private readonly atmosphereGeometry = new THREE.BufferGeometry();
  private readonly atmosphereMaterial = new THREE.PointsMaterial({
    color: 0x70dfff,
    size: 0.045,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    sizeAttenuation: true,
    blending: THREE.AdditiveBlending,
  });
  private readonly atmosphere: THREE.Points;
  private readonly skylineGeometry = new THREE.BoxGeometry(0.52, 1, 0.52);
  private readonly skylineMaterial = new THREE.MeshStandardMaterial({
    color: 0x07182a,
    emissive: 0x04182a,
    emissiveIntensity: 0.72,
    roughness: 0.68,
    metalness: 0.32,
  });
  private readonly skylineBeaconGeometry = new THREE.OctahedronGeometry(0.085, 0);
  private readonly skylineBeaconMaterial = new THREE.MeshBasicMaterial({
    color: 0x75e9ff,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
  });
  private readonly waveGeometry = new THREE.RingGeometry(0.18, 0.25, 32);
  private readonly waves: ImpactWave[] = [];
  private readonly attackTrailGeometry = new THREE.TorusGeometry(0.48, 0.018, 6, 28, Math.PI * 0.48);
  private readonly attackTrails: AttackTrail[] = [];
  private readonly ghostBodyGeometry = new THREE.CylinderGeometry(0.28, 0.35, 1.02, 8);
  private readonly ghostHeadGeometry = new THREE.SphereGeometry(0.2, 8, 6);
  private readonly ghosts: GhostPulse[] = [];
  private quality: GraphicsQuality;
  private impactLightLife = 0;
  private impactExposure = 0;
  private arenaShockStrength = 0;
  private readonly arenaShockColor = new THREE.Color(0x38cfff);
  private pendingAttackerId: string | null = null;
  private pendingAttackerHitStop = 0;
  private latestP1: FighterRuntime | null = null;
  private latestP2: FighterRuntime | null = null;
  private lastP1TrailSpawn = -Infinity;
  private lastP2TrailSpawn = -Infinity;
  private lastGhostSpawn = -Infinity;
  private readonly previousP1Position = new THREE.Vector3();
  private hasPreviousP1Position = false;

  constructor(
    scene: THREE.Scene,
    private readonly renderer: THREE.WebGLRenderer,
    arenaRadius: number,
    quality: GraphicsQuality,
  ) {
    this.quality = quality;
    this.group.name = "tps-graphics-director";
    scene.add(this.group);

    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = baseExposure(quality);

    this.p1Shadow.name = "tps-contact-shadow-p1";
    this.p2Shadow.name = "tps-contact-shadow-p2";
    for (const shadow of [this.p1Shadow, this.p2Shadow]) {
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.y = 0.018;
      shadow.renderOrder = 2;
    }
    this.playerGroundRing.name = "tps-player-ground-ring";
    this.playerGroundRing.rotation.x = -Math.PI / 2;
    this.playerGroundRing.position.y = 0.028;

    this.arenaGlowGeometry = new THREE.RingGeometry(arenaRadius - 0.36, arenaRadius - 0.20, 96);
    this.arenaGlow = new THREE.Mesh(this.arenaGlowGeometry, this.arenaGlowMaterial);
    this.arenaGlow.name = "tps-arena-energy-ring";
    this.arenaGlow.rotation.x = -Math.PI / 2;
    this.arenaGlow.position.y = 0.022;

    this.centerGlow.name = "tps-center-energy-ring";
    this.centerGlow.rotation.x = -Math.PI / 2;
    this.centerGlow.position.y = 0.025;

    this.floorCore.name = "tps-floor-core";
    this.floorCore.rotation.x = -Math.PI / 2;
    this.floorCore.position.y = -0.002;

    this.p1Rim.name = "tps-rim-light-p1";
    this.p2Rim.name = "tps-rim-light-p2";
    this.impactLight.name = "tps-impact-light";

    const count = TPS_GRAPHICS_PROFILE.highAtmospherePoints;
    const positions = new Float32Array(count * 3);
    for (let index = 0; index < count; index += 1) {
      const angle = index * 2.399963229728653;
      const radius = arenaRadius + 3.0 + (index % 13) * 0.72;
      positions[index * 3] = Math.cos(angle) * radius;
      positions[index * 3 + 1] = 1.2 + ((index * 17) % 31) * 0.22;
      positions[index * 3 + 2] = Math.sin(angle) * radius;
    }
    this.atmosphereGeometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    this.atmosphereGeometry.setDrawRange(0, pointCount(quality));
    this.atmosphere = new THREE.Points(this.atmosphereGeometry, this.atmosphereMaterial);
    this.atmosphere.name = "tps-atmosphere-points";

    this.group.add(
      this.p1Shadow,
      this.p2Shadow,
      this.floorCore,
      this.playerGroundRing,
      this.arenaGlow,
      this.centerGlow,
      this.p1Rim,
      this.p2Rim,
      this.impactLight,
      this.atmosphere,
    );

    for (let index = 0; index < TPS_GRAPHICS_PROFILE.floorAccentArcs; index += 1) {
      const layer = index % 3;
      const radius = 2.12 + layer * 1.34;
      const thetaStart = index * (Math.PI * 2 / TPS_GRAPHICS_PROFILE.floorAccentArcs) + layer * 0.085;
      const geometry = new THREE.RingGeometry(radius, radius + 0.052, 18, 1, thetaStart, 0.42);
      const accent = new THREE.Mesh(geometry, this.floorAccentMaterial);
      accent.name = `tps-floor-accent-${index}`;
      accent.rotation.x = -Math.PI / 2;
      accent.position.y = 0.013;
      this.floorAccentGeometries.push(geometry);
      this.group.add(accent);
    }

    for (let index = 0; index < TPS_GRAPHICS_PROFILE.skylineMonoliths; index += 1) {
      const angle = index * (Math.PI * 2 / TPS_GRAPHICS_PROFILE.skylineMonoliths) + Math.PI / 8;
      const radius = arenaRadius + 6.1;
      const height = 4.2 + (index % 4) * 0.72;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      const tower = new THREE.Mesh(this.skylineGeometry, this.skylineMaterial);
      tower.name = `tps-skyline-monolith-${index}`;
      tower.position.set(x, height * 0.5 - 0.18, z);
      tower.scale.y = height;
      tower.rotation.y = -angle + Math.PI / 4;
      const beacon = new THREE.Mesh(this.skylineBeaconGeometry, this.skylineBeaconMaterial);
      beacon.name = `tps-skyline-beacon-${index}`;
      beacon.position.set(x, height + 0.06, z);
      this.group.add(tower, beacon);
    }

    for (let index = 0; index < TPS_GRAPHICS_PROFILE.impactWavePool; index += 1) {
      const material = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(this.waveGeometry, material);
      mesh.name = `tps-impact-wave-${index}`;
      mesh.visible = false;
      mesh.renderOrder = 24;
      this.group.add(mesh);
      this.waves.push({ mesh, life: 0, maxLife: 0, baseOpacity: 0 });
    }

    for (let index = 0; index < TPS_GRAPHICS_PROFILE.attackTrailPool; index += 1) {
      const material = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(this.attackTrailGeometry, material);
      mesh.name = `tps-attack-trail-${index}`;
      mesh.visible = false;
      mesh.renderOrder = 18;
      this.group.add(mesh);
      this.attackTrails.push({ mesh, life: 0, maxLife: 0 });
    }

    for (let index = 0; index < TPS_GRAPHICS_PROFILE.quickstepGhostPool; index += 1) {
      const material = new THREE.MeshBasicMaterial({
        color: 0xff6f8b,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        depthTest: true,
        blending: THREE.AdditiveBlending,
      });
      const ghost = new THREE.Group();
      ghost.name = `tps-quickstep-ghost-${index}`;
      const body = new THREE.Mesh(this.ghostBodyGeometry, material);
      body.position.y = 0.78;
      const head = new THREE.Mesh(this.ghostHeadGeometry, material);
      head.position.y = 1.47;
      ghost.add(body, head);
      ghost.visible = false;
      this.group.add(ghost);
      this.ghosts.push({ group: ghost, material, life: 0, maxLife: 0 });
    }
    this.setQuality(quality);
  }

  setQuality(quality: GraphicsQuality): void {
    this.quality = quality;
    this.renderer.toneMappingExposure = baseExposure(quality) + this.impactExposure;
    const low = quality === "LOW";
    this.atmosphere.visible = !low;
    this.atmosphereGeometry.setDrawRange(0, pointCount(quality));
    this.floorAccentMaterial.opacity = low ? 0.11 : 0.2;
    this.skylineMaterial.emissiveIntensity = low ? 0.42 : 0.72;
    this.skylineBeaconMaterial.opacity = low ? 0.45 : 0.72;
    this.p1Rim.intensity = low ? 0.32 : 0.68;
    this.p2Rim.intensity = low ? 0.32 : 0.68;
  }

  hit(event: HitEvent, camera: THREE.Camera): void {
    const cinematicImpact = event.move.cinematicRole === "meteorSlam"
      || event.move.cinematicRole === "powerRush";
    const tier = cinematicImpact ? 3 : tpsImpactTier(event.move.id, event.move.power);
    const visualTier: ImpactTier = event.blocked ? 1 : tier;
    const color = event.blocked ? 0x62e8ff : event.counter ? 0xffd85d : event.attacker === "p1" ? 0xff4f70 : 0x58d9ff;
    const tierBoost = visualTier === 3 ? 1.42 : visualTier === 2 ? 1.18 : 1;
    const strength = Math.max(0.7, event.move.power * (event.blocked ? 0.7 : 1) * tierBoost);
    const waveCount = event.blocked ? 1 : visualTier === 3 ? 2 : 1;
    const contactPoint = new THREE.Vector3(event.position.x, event.position.y, event.position.z);
    const facing = camera.position.clone().sub(contactPoint).normalize();
    const cameraRight = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion).normalize();
    const contactSide = event.move.visualContact === "LEFT_FIST" || event.move.visualContact === "LEFT_FOOT"
      ? -1
      : event.move.visualContact === "RIGHT_FIST" || event.move.visualContact === "RIGHT_FOOT"
        ? 1
        : event.attacker === "p1" ? -1 : 1;
    // Float the ring slightly toward the camera and toward the striking limb.
    // This keeps impact feedback strong without painting an opaque target over
    // the two overlapping torsos at close range.
    const visualPoint = contactPoint.clone()
      .addScaledVector(facing, 0.12)
      .addScaledVector(cameraRight, contactSide * 0.12);

    for (let index = 0; index < waveCount; index += 1) {
      const wave = this.waves.find((item) => item.life <= 0) ?? this.waves[index % this.waves.length];
      wave.life = 0.15 + strength * 0.028 + index * 0.014;
      wave.maxLife = wave.life;
      wave.mesh.visible = true;
      wave.mesh.position.copy(visualPoint);
      wave.mesh.scale.setScalar(0.54 + strength * 0.12 + index * 0.10);
      wave.mesh.material.color.setHex(color);
      wave.baseOpacity = event.blocked
        ? 0.24
        : visualTier === 3
          ? Math.max(0.27, 0.38 - index * 0.08)
          : visualTier === 2
            ? 0.29
            : 0.24;
      wave.mesh.material.opacity = wave.baseOpacity;
      wave.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), facing);
      wave.mesh.rotateZ(index * 0.52);
    }

    this.impactLight.position.set(event.position.x, event.position.y, event.position.z);
    this.impactLight.color.setHex(color);
    this.impactLight.intensity = this.quality === "LOW" ? 0.72 + visualTier * 0.12 : 2.25 + strength * (visualTier === 3 ? 1.08 : 0.78);
    this.impactLightLife = 0.12 + strength * 0.025 + (visualTier - 1) * 0.025;
    this.impactExposure = Math.max(
      this.impactExposure,
      event.blocked ? 0.025 : visualTier === 3 ? TPS_IMPACT_FEEL_PROFILE.heavyExposurePunch : visualTier === 2 ? 0.085 : 0.045,
    );

    // The stadium responds to major contacts with a fast, low-opacity color
    // surge. Reuse the arena's existing meshes: no bloom pass or new draw calls.
    this.arenaShockStrength = Math.max(
      this.arenaShockStrength,
      event.blocked ? 0.12 : visualTier === 3 ? 1 : visualTier === 2 ? 0.57 : 0.25,
    );
    this.arenaShockColor.setHex(color);
    this.group.userData.tpsArenaShockStrength = this.arenaShockStrength;

    // Throws already own a long launch/animation beat. Shared strike hitstop there
    // only delays the next action after the throw has visually finished, so reserve
    // the new attacker freeze for punches and kicks where contact needs extra weight.
    const sharedHitStop = event.move.hitLevel === "THROW" ? 0 : sharedHitStopForTier(tier, event.blocked);
    const attacker = event.attacker === this.latestP1?.id
      ? this.latestP1
      : event.attacker === this.latestP2?.id
        ? this.latestP2
        : null;
    if (sharedHitStop > 0 && attacker) {
      attacker.hitStop = Math.max(attacker.hitStop, sharedHitStop);
      this.pendingAttackerId = null;
      this.pendingAttackerHitStop = 0;
    } else if (sharedHitStop > 0) {
      this.pendingAttackerId = event.attacker;
      this.pendingAttackerHitStop = Math.max(this.pendingAttackerHitStop, sharedHitStop);
    }

    this.group.userData.lastImpactTier = visualTier;
    this.group.userData.lastImpactMove = event.move.id;
    this.group.userData.lastImpactHeight = event.position.y;
    this.group.userData.lastSharedAttackerHitStop = sharedHitStop;
    this.group.userData.lastImpactWaveCount = waveCount;
    this.group.userData.lastImpactVisualSideOffset = contactSide * 0.12;
    this.group.userData.lastImpactVisualDepthOffset = 0.12;
  }

  update(p1: FighterRuntime, p2: FighterRuntime, time: number, delta: number): void {
    this.latestP1 = p1;
    this.latestP2 = p2;
    if (this.pendingAttackerHitStop > 0 && this.pendingAttackerId) {
      const attacker = this.pendingAttackerId === p1.id ? p1 : this.pendingAttackerId === p2.id ? p2 : null;
      if (attacker) attacker.hitStop = Math.max(attacker.hitStop, this.pendingAttackerHitStop);
      this.pendingAttackerId = null;
      this.pendingAttackerHitStop = 0;
    }

    this.updateFighterShadow(this.p1Shadow, this.p1ShadowMaterial, p1, time);
    this.updateFighterShadow(this.p2Shadow, this.p2ShadowMaterial, p2, time + 0.37);

    this.playerGroundRing.position.set(p1.position.x, 0.028, p1.position.z);
    const playerPulse = 0.96 + Math.sin(time * 5.2) * 0.045;
    this.playerGroundRing.scale.setScalar(playerPulse);
    this.playerGroundMaterial.opacity = p1.state === "SIDESTEP" ? 0.36 : p1.state === "ATTACK" ? 0.28 : 0.17;

    const fighterForward = horizontalDirection(p1.position, p2.position);
    const fighterRight = new THREE.Vector3(-fighterForward.z, 0, fighterForward.x);
    this.p1Rim.position.copy(p1.position).addScaledVector(fighterForward, -1.18).addScaledVector(fighterRight, 0.92);
    this.p1Rim.position.y = 1.58;
    this.p2Rim.position.copy(p2.position).addScaledVector(fighterForward, 1.18).addScaledVector(fighterRight, -0.92);
    this.p2Rim.position.y = 1.58;
    const rimPulse = 0.92 + Math.sin(time * 4.4) * 0.055;
    if (this.quality !== "LOW") {
      this.p1Rim.intensity = (p1.state === "ATTACK" ? 1.08 : 0.68) * rimPulse;
      this.p2Rim.intensity = (p2.state === "ATTACK" ? 1.08 : 0.68) * rimPulse;
    }

    this.spawnAttackTrail(p1, p2, time, true);
    this.spawnAttackTrail(p2, p1, time, false);
    const p1Motion = this.hasPreviousP1Position ? p1.position.clone().sub(this.previousP1Position) : new THREE.Vector3();
    if (p1.state === "SIDESTEP" && time - this.lastGhostSpawn >= 0.055) {
      this.spawnQuickstepGhost(p1, p2, p1Motion);
      this.lastGhostSpawn = time;
    }
    this.previousP1Position.copy(p1.position);
    this.hasPreviousP1Position = true;

    const arenaShock = this.arenaShockStrength * this.arenaShockStrength;
    this.arenaShockStrength = Math.max(0, this.arenaShockStrength - delta * 2.7);
    this.arenaGlowMaterial.color.setHex(0x38cfff).lerp(this.arenaShockColor, arenaShock * 0.65);
    this.centerGlowMaterial.color.setHex(0x4ddcff).lerp(this.arenaShockColor, arenaShock * 0.50);
    this.arenaGlowMaterial.opacity = Math.min(0.28, 0.09 + Math.sin(time * 1.7) * 0.025 + arenaShock * 0.15);
    this.centerGlowMaterial.opacity = Math.min(0.21, 0.055 + Math.sin(time * 2.3 + 0.8) * 0.025 + arenaShock * 0.10);
    this.floorAccentMaterial.opacity = (this.quality === "LOW" ? 0.095 : 0.17) + Math.sin(time * 1.35) * 0.035 + arenaShock * 0.045;
    this.floorCoreMaterial.emissiveIntensity = 0.38 + Math.sin(time * 1.9) * 0.06 + arenaShock * 0.18;
    this.group.userData.tpsArenaShockStrength = this.arenaShockStrength;
    const arenaPulse = 1 + Math.sin(time * 1.55) * 0.0025;
    this.arenaGlow.scale.setScalar(arenaPulse);
    this.atmosphere.rotation.y = time * 0.012;

    for (const wave of this.waves) {
      if (wave.life <= 0) continue;
      wave.life -= delta;
      const progress = 1 - Math.max(0, wave.life) / Math.max(1e-4, wave.maxLife);
      wave.mesh.scale.multiplyScalar(1 + delta * (4.6 + progress * 2.2));
      wave.mesh.material.opacity = Math.max(0, (1 - progress) * wave.baseOpacity);
      if (wave.life <= 0) {
        wave.mesh.visible = false;
        wave.mesh.material.opacity = 0;
      }
    }

    for (const trail of this.attackTrails) {
      if (trail.life <= 0) continue;
      trail.life -= delta;
      const progress = 1 - Math.max(0, trail.life) / Math.max(1e-4, trail.maxLife);
      trail.mesh.material.opacity = Math.max(0, (1 - progress) * 0.22);
      trail.mesh.scale.multiplyScalar(1 + delta * 1.35);
      if (trail.life <= 0) {
        trail.mesh.visible = false;
        trail.mesh.material.opacity = 0;
      }
    }

    for (const ghost of this.ghosts) {
      if (ghost.life <= 0) continue;
      ghost.life -= delta;
      const progress = 1 - Math.max(0, ghost.life) / Math.max(1e-4, ghost.maxLife);
      ghost.material.opacity = Math.max(0, (1 - progress) * 0.19);
      ghost.group.scale.setScalar(1 + progress * 0.045);
      if (ghost.life <= 0) {
        ghost.group.visible = false;
        ghost.material.opacity = 0;
      }
    }

    if (this.impactLightLife > 0) {
      this.impactLightLife -= delta;
      this.impactLight.intensity *= Math.exp(-18 * delta);
      if (this.impactLightLife <= 0) this.impactLight.intensity = 0;
    }

    if (this.impactExposure > 0.0005) this.impactExposure *= Math.exp(-22 * delta);
    else this.impactExposure = 0;
    this.renderer.toneMappingExposure = baseExposure(this.quality) + this.impactExposure;
  }

  reset(): void {
    this.arenaShockStrength = 0;
    this.arenaShockColor.setHex(0x38cfff);
    this.arenaGlowMaterial.color.setHex(0x38cfff);
    this.centerGlowMaterial.color.setHex(0x4ddcff);
    this.group.userData.tpsArenaShockStrength = 0;
    this.impactLight.intensity = 0;
    this.impactLightLife = 0;
    this.impactExposure = 0;
    this.pendingAttackerId = null;
    this.pendingAttackerHitStop = 0;
    this.renderer.toneMappingExposure = baseExposure(this.quality);
    this.group.userData.lastImpactTier = 0;
    this.group.userData.lastImpactMove = null;
    this.group.userData.lastImpactHeight = 0;
    this.group.userData.lastSharedAttackerHitStop = 0;
    this.group.userData.lastImpactWaveCount = 0;
    this.lastP1TrailSpawn = -Infinity;
    this.lastP2TrailSpawn = -Infinity;
    this.lastGhostSpawn = -Infinity;
    this.hasPreviousP1Position = false;
    for (const wave of this.waves) {
      wave.life = 0;
      wave.maxLife = 0;
      wave.baseOpacity = 0;
      wave.mesh.visible = false;
      wave.mesh.material.opacity = 0;
    }
    for (const trail of this.attackTrails) {
      trail.life = 0;
      trail.maxLife = 0;
      trail.mesh.visible = false;
      trail.mesh.material.opacity = 0;
    }
    for (const ghost of this.ghosts) {
      ghost.life = 0;
      ghost.maxLife = 0;
      ghost.group.visible = false;
      ghost.material.opacity = 0;
    }
  }

  private spawnAttackTrail(attacker: FighterRuntime, defender: FighterRuntime, time: number, p1: boolean): void {
    const move = attacker.currentMove;
    if (attacker.state !== "ATTACK" || !move) return;
    const lastSpawn = p1 ? this.lastP1TrailSpawn : this.lastP2TrailSpawn;
    if (time - lastSpawn < 0.12) return;
    if (move.animation === "throw") return;
    if (attacker.moveTick > move.startup + move.active + 1) return;
    if (p1) this.lastP1TrailSpawn = time;
    else this.lastP2TrailSpawn = time;

    const trail = this.attackTrails.find((item) => item.life <= 0) ?? this.attackTrails[0];
    const forward = horizontalDirection(attacker.position, defender.position);
    const right = new THREE.Vector3(-forward.z, 0, forward.x);
    const kick = move.animation === "kick" || move.visualContact === "LEFT_FOOT" || move.visualContact === "RIGHT_FOOT";
    const active = attacker.isActive();
    const tier = tpsImpactTier(move.id, move.power);
    trail.life = active ? 0.09 + (tier - 1) * 0.012 : 0.065 + (tier - 1) * 0.008;
    trail.maxLife = trail.life;
    trail.mesh.visible = true;
    const contactSide = move.visualContact === "LEFT_FIST" || move.visualContact === "LEFT_FOOT" ? -1 : move.visualContact === "RIGHT_FIST" || move.visualContact === "RIGHT_FOOT" ? 1 : 0;
    trail.mesh.position.copy(attacker.position)
      .addScaledVector(forward, kick ? 0.78 : 0.76)
      .addScaledVector(right, contactSide * (kick ? 0.28 : 0.34));
    trail.mesh.position.y = kick ? 0.78 : 1.42;
    trail.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), right);
    trail.mesh.rotateZ((attacker.moveTick / Math.max(1, move.startup + move.active)) * 0.55 - 0.26);
    const tierScale = 1 + (tier - 1) * 0.12;
    trail.mesh.scale.set((kick ? 1.08 : 0.74) * tierScale, (kick ? 0.74 : 0.52) * tierScale, 1);
    trail.mesh.material.color.setHex(attacker.definition.colors.glow);
    trail.mesh.material.opacity = active ? 0.20 + (tier - 1) * 0.045 : 0.09 + (tier - 1) * 0.022;
  }

  private spawnQuickstepGhost(fighter: FighterRuntime, opponent: FighterRuntime, motion: THREE.Vector3): void {
    const ghost = this.ghosts.find((item) => item.life <= 0) ?? this.ghosts[0];
    const forward = horizontalDirection(fighter.position, opponent.position);
    ghost.life = 0.26;
    ghost.maxLife = ghost.life;
    ghost.group.visible = true;
    const fallbackRight = new THREE.Vector3(-forward.z, 0, forward.x);
    const motionDirection = motion.clone().setY(0);
    if (motionDirection.lengthSq() < 1e-5) {
      const sideSign = fighter.input.right ? 1 : fighter.input.left ? -1 : 1;
      motionDirection.copy(fallbackRight).multiplyScalar(sideSign);
    } else {
      motionDirection.normalize();
    }
    ghost.group.position.copy(fighter.position).addScaledVector(motionDirection, -0.58);
    ghost.group.rotation.set(0, Math.atan2(forward.x, forward.z), 0);
    ghost.group.scale.setScalar(0.96);
    ghost.material.color.setHex(fighter.definition.colors.glow);
    ghost.material.opacity = 0.22;
  }

  private updateFighterShadow(
    shadow: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>,
    material: THREE.MeshBasicMaterial,
    fighter: FighterRuntime,
    time: number,
  ): void {
    shadow.position.set(fighter.position.x, 0.018, fighter.position.z);
    const height = Math.max(0, fighter.position.y);
    const lift = Math.min(1, height / 2.4);
    const evadeStretch = fighter.state === "SIDESTEP" ? 1.12 : 1;
    const spread = 1 + lift * .42;
    shadow.scale.set(evadeStretch * spread, spread * .84, 1);
    material.opacity = .69 * (1 - lift * .73);
    // Contact shadow is fixed by height, not an unrelated idle pulse.
    void time;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.shadowGeometry.dispose();
    this.shadowMap.dispose();
    this.p1ShadowMaterial.dispose();
    this.p2ShadowMaterial.dispose();
    this.playerGroundGeometry.dispose();
    this.playerGroundMaterial.dispose();
    this.arenaGlowGeometry.dispose();
    this.arenaGlowMaterial.dispose();
    this.centerGlowGeometry.dispose();
    this.centerGlowMaterial.dispose();
    this.floorCoreGeometry.dispose();
    this.floorCoreMaterial.dispose();
    for (const geometry of this.floorAccentGeometries) geometry.dispose();
    this.floorAccentMaterial.dispose();
    this.atmosphereGeometry.dispose();
    this.atmosphereMaterial.dispose();
    this.skylineGeometry.dispose();
    this.skylineMaterial.dispose();
    this.skylineBeaconGeometry.dispose();
    this.skylineBeaconMaterial.dispose();
    this.waveGeometry.dispose();
    for (const wave of this.waves) wave.mesh.material.dispose();
    this.attackTrailGeometry.dispose();
    for (const trail of this.attackTrails) trail.mesh.material.dispose();
    this.ghostBodyGeometry.dispose();
    this.ghostHeadGeometry.dispose();
    for (const ghost of this.ghosts) ghost.material.dispose();
    this.group.clear();
  }
}
