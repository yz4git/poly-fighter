import test from "node:test";
import * as THREE from "three";
import { TpsHypeDirector } from "../src/game/tps-hype";
import { FIGHTER_DEFINITIONS } from "../src/game/definitions";
import assert from "node:assert/strict";
import { CpuFunDirector, type CpuActorSnapshot } from "../src/game/cpu-director";
import { tpsCpuStyle, tpsCpuStyleWeight, tpsCpuReactionDelay, tpsCpuEdgeSteering } from "../src/game/tps-cpu-style";

const actor: CpuActorSnapshot = {
  health: 100, guardDamage: 0, state: "IDLE", moveId: null,
  movePower: 0, isActive: false, grounded: true, x: 0, z: 0, facing: 1,
};

test("four rival styles favor different authored tactics", () => {
  assert.equal(new Set(["KAIRO","SERA","VANTA","AXION"].map(id => tpsCpuStyle(id as "KAIRO" | "SERA" | "VANTA" | "AXION").label)).size, 4);
  assert.ok(tpsCpuStyleWeight("KAIRO", "STRAIGHT") > tpsCpuStyleWeight("SERA", "STRAIGHT"));
  assert.ok(tpsCpuStyleWeight("SERA", "SIDESTEP") > tpsCpuStyleWeight("AXION", "SIDESTEP"));
  assert.ok(tpsCpuStyleWeight("VANTA", "COUNTER") > tpsCpuStyleWeight("KAIRO", "COUNTER"));
  assert.ok(tpsCpuStyleWeight("AXION", "THROW") > tpsCpuStyleWeight("SERA", "THROW"));
  assert.equal(tpsCpuStyleWeight(undefined, "THROW"), 1);
});

test("styled rivals cannot react to an attack before observing its visible window", () => {
  const director = new CpuFunDirector("NORMAL", 47, "VANTA");
  const opponent: CpuActorSnapshot = { ...actor, state: "ATTACK", moveId: "jab", isActive: true, moveTick: 1 };
  const situation = { self: actor, opponent, distance: 1.5 };
  for (let i = 1; i < tpsCpuReactionDelay("NORMAL"); i += 1) {
    opponent.moveTick = i;
    director.observe(situation);
    assert.equal(director.decide(situation).reason, "visible-threat-reaction-window");
  }
  opponent.moveTick = tpsCpuReactionDelay("NORMAL");
  director.observe(situation);
  assert.notEqual(director.decide(situation).reason, "visible-threat-reaction-window");
  assert.equal(director.decide(situation).reason, "visible-threat-reaction-window");
  opponent.moveTick = 1;
  director.observe(situation);
  assert.equal(director.decide(situation).reason, "visible-threat-reaction-window");
  assert.ok(tpsCpuReactionDelay("EASY") > tpsCpuReactionDelay("HARD"));
});

test("edge steering redirects outward locomotion and preserves inward movement", () => {
  const edge = tpsCpuEdgeSteering(6.08, 0, 1, 0, 6.08, 1);
  assert.ok(edge.corrected);
  assert.ok(edge.x < 0 && edge.z > 0);
  const other = tpsCpuEdgeSteering(6.08, 0, 1, 0, 6.08, -1);
  assert.ok(other.z < 0);
  assert.deepEqual(tpsCpuEdgeSteering(6.08, 0, -1, 0, 6.08, 1), { x: -1, z: 0, corrected: false });
  assert.deepEqual(tpsCpuEdgeSteering(0, 0, 1, 0, 6.08, 1), { x: 1, z: 0, corrected: false });
});

test("camera motion off suppresses impacts without stopping pooled visual effects", () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(47, 2.5, .1, 80);
  camera.position.set(0, 2, 5);
  const director = new TpsHypeDirector(scene);
  try {
    const move = Object.values(FIGHTER_DEFINITIONS)[0].moves.power;
    director.hit({ attacker: "p1", defender: "p2", move, blocked: false,
      counter: true, throwEscape: false, damage: 12, position: { x: 0, y: 1.4, z: 0 } }, camera);
    const position = camera.position.clone();
    const orientation = camera.quaternion.clone();
    const ring = director.group.getObjectByName("tps-hype-shock-ring-0");
    assert.ok(ring?.visible);
    director.update(camera, 1 / 60, false);
    assert.ok(camera.position.equals(position));
    assert.ok(camera.quaternion.equals(orientation));
    assert.equal(camera.fov, 47);
    for (let i = 0; i < 60; i += 1) director.update(camera, 1 / 60, false);
    assert.equal(ring?.visible, false);
    director.update(camera, 1 / 60, true);
    assert.ok(camera.position.equals(position));
    assert.equal(camera.fov, 47);
  } finally { director.dispose(); }
});
