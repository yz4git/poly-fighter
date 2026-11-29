import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { AUTHORED_MOTION_EVENTS, authoredBakePhases, authoredMotionEvents, throwMotionBeats } from "../src/game/combat-motion-timeline";
import { setInstanceOutfitColors } from "../src/game/quaternius-outfit-skin";

test("all authored attack bake grids contain exact contact and follow-through events", () => {
  for (const [name, event] of Object.entries(AUTHORED_MOTION_EVENTS)) {
    for (const count of [25, 51, 61]) {
      const phases = authoredBakePhases(name, count);
      assert.equal(phases[0], 0);
      assert.equal(phases.at(-1), 1);
      assert.ok(phases.includes(event.contact), name);
      assert.ok(phases.includes(event.contactExit), name);
      const f32 = Float32Array.from(phases);
      for (let i = 1; i < f32.length; i++) assert.ok(f32[i] > f32[i - 1], name);
    }
  }
  assert.deepEqual(authoredBakePhases("CM_Ready", 5), [0,.25,.5,.75,1]);
});

test("throw holds grip at contact and releases only after it", () => {
  const { contact, contactExit } = authoredMotionEvents("CM_Throw");
  assert.deepEqual(throwMotionBeats(0), { prep: 0, grip: 0, release: 0 });
  assert.equal(throwMotionBeats(contact).grip, 1);
  assert.equal(throwMotionBeats(contact).release, 0);
  assert.ok(throwMotionBeats(contactExit).release > 0);
  assert.deepEqual(throwMotionBeats(1), { prep: 0, grip: 0, release: 0 });
});

test("same body geometry supports distinct fighter palettes without mutating the cached source", () => {
  const source = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshStandardMaterial();
  const a = new THREE.Mesh(source, material), b = new THREE.Mesh(source, material);
  const n = source.getAttribute("position").count * 3;
  setInstanceOutfitColors(a, new Float32Array(n).fill(.2));
  setInstanceOutfitColors(b, new Float32Array(n).fill(.8));
  assert.notEqual(a.geometry, b.geometry);
  assert.notEqual(a.geometry, source);
  assert.equal(source.getAttribute("color"), undefined);
  assert.ok(Math.abs(a.geometry.getAttribute("color").getX(0) - .2) < 1e-6);
  assert.ok(Math.abs(b.geometry.getAttribute("color").getX(0) - .8) < 1e-6);
  const previous = a.geometry;
  setInstanceOutfitColors(a, new Float32Array(n).fill(.4));
  assert.equal(a.geometry, previous);
  assert.throws(() => setInstanceOutfitColors(b, new Float32Array(1)));
  a.geometry.dispose(); b.geometry.dispose(); source.dispose(); material.dispose();
});
