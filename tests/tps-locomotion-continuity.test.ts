import test from "node:test";
import assert from "node:assert/strict";
import { blendedCombatStride, combatStride, sampleCombatLocomotionBody, combatFootCycle } from "../src/game/combat-motion-clock";
import { authoredMotionEvents, sampleCombatMotionAtEvent } from "../src/game/combat-motion-timeline";
import { FixedStepClock } from "../src/game/fixed";

test("continuous stride agrees with each authored direction and remains smooth across sector boundaries", () => {
  for (const speed of [true, false]) {
    for (let i = -8; i <= 8; i++) {
      const a = i * Math.PI / 4;
      assert.ok(Math.abs(blendedCombatStride(speed, a) - combatStride(speed, Math.sin(a))) < 1e-8);
      assert.ok(Math.abs(blendedCombatStride(speed, a - .0001) - blendedCombatStride(speed, a + .0001)) < .0001);
    }
    for (let i = 0; i < 360; i++) {
      const stride = blendedCombatStride(speed, i * Math.PI / 180);
      assert.ok(stride >= .1 && stride <= .30 + 1e-9);
    }
  }
});

test("authored walk weight transfer follows the support foot and loops continuously", () => {
  for (const speed of [true, false]) {
    const a = sampleCombatLocomotionBody(0, .5, .5, speed);
    const b = sampleCombatLocomotionBody(1, .5, .5, speed);
    for (const key of Object.keys(a) as (keyof typeof a)[]) {
      assert.ok(Math.abs(a[key] - b[key]) < 1e-8);
    }
    for (let i = 0; i <= 100; i++) {
      const u = i / 100;
      const l = combatFootCycle(u), r = combatFootCycle(u + .5);
      const body = sampleCombatLocomotionBody(u, .5, .5, speed);
      assert.ok(Object.values(body).every(Number.isFinite));
      assert.ok(Math.abs(body.side) <= .016 + 1e-8);
      assert.ok(body.side * (l.lift - r.lift) >= 0);
      assert.ok(Math.abs(body.guardCounter) <= .009 + 1e-8);
    }
  }
});

test("fixed motion timestamps advance separately for every catch-up tick", () => {
  const clock = new FixedStepClock(1 / 60);
  let poseTime = 0;
  const samples: number[] = [];
  clock.advance(4.1 / 60, () => { poseTime += clock.stepSeconds; samples.push(poseTime); });
  assert.equal(samples.length, 4);
  assert.equal(new Set(samples).size, 4);
  assert.ok(Math.abs(samples[3] - 4 / 60) < 1e-10);
});

test("authored contact, overtravel and recovery remain fixed to combat frames", () => {
  const move = { startup: 12, active: 4, recovery: 18 };
  for (const name of ["BF_Cross_R", "BF_Power_R", "BF_FrontKick_R", "BF_LowKick_L", "BF_RisingKick_R", "CM_Video_SpinKick"]) {
    const event = authoredMotionEvents(name);
    const before = sampleCombatMotionAtEvent(move, 11, event);
    const hit = sampleCombatMotionAtEvent(move, 12, event);
    const follow = sampleCombatMotionAtEvent(move, 15, event);
    const end = sampleCombatMotionAtEvent(move, 33, event);
    assert.ok(before.phase < hit.phase);
    assert.equal(hit.phase, event.contact);
    assert.equal(hit.contactWeight, 1);
    assert.equal(follow.phase, event.contactExit);
    assert.equal(end.phase, 1);
    assert.equal(end.contactWeight, 0);
  }
});
