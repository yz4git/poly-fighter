import test from "node:test";
import assert from "node:assert/strict";
import { InputSystem } from "../src/game/input";
import { TpsFrameBudget } from "../src/game/tps-frame-budget";

test("sub-frame attack preserves press-time direction and fires once", () => {
  const input = new InputSystem();
  input.press("up", "pad");
  input.press("punch", "attack");
  input.release("punch", "attack");
  input.releaseOwner("pad");
  assert.equal(input.frame().punch, false);
  const first = input.frameForTick();
  assert.equal(first.punch, true);
  assert.equal(first.up, true);
  assert.equal(input.frameForTick().punch, false);
  assert.equal(input.frameForTick().up, false);
});

test("rapid distinct taps have a release edge between them", () => {
  const input = new InputSystem();
  for (let i = 0; i < 2; i += 1) {
    input.press("punch", "touch");
    input.release("punch", "touch");
  }
  assert.deepEqual(Array.from({ length: 4 }, () => input.frameForTick().punch), [true, false, true, false]);
});

test("multiple owners do not create ghost attack edges", () => {
  const input = new InputSystem();
  input.press("punch", "touch");
  input.press("punch", "keyboard");
  assert.equal(input.frameForTick().punch, true);
  input.release("punch", "touch");
  assert.equal(input.frameForTick().punch, true);
  input.release("punch", "keyboard");
  assert.equal(input.frameForTick().punch, false);
  input.press("guard", "touch");
  input.clear();
  assert.equal(input.frameForTick().guard, false);
});

function controller(axes: number[], pressed: number[]): Gamepad {
  return {
    connected: true, mapping: "standard", index: 0, axes,
    buttons: Array.from({ length: 16 }, (_, i) => ({
      pressed: pressed.includes(i), touched: pressed.includes(i), value: pressed.includes(i) ? 1 : 0,
    })),
  } as Gamepad;
}

test("standard gamepad deadzone, directional attack and disconnect ownership", () => {
  const input = new InputSystem();
  input.pollGamepad([controller([0.1, -0.1], [])]);
  assert.equal(input.frameForTick().up, false);
  input.pollGamepad([controller([0, -0.9], [0])]);
  const hit = input.frameForTick();
  assert.equal(hit.up, true);
  assert.equal(hit.punch, true);
  input.press("up", "touch");
  input.pollGamepad([]);
  assert.equal(input.frameForTick().punch, false);
  assert.equal(input.frameForTick().up, true);
});

test("adaptive budget ignores a hitch, reduces on sustained load, and recovers slowly", () => {
  const budget = new TpsFrameBudget();
  const sample = (n: number, ms: number, adaptive = true) => {
    for (let i = 0; i < n; i += 1) budget.sample(ms, adaptive);
  };
  sample(60, 16.6);
  budget.sample(100, true);
  sample(89, 16.6);
  assert.equal(budget.scale, 1);
  sample(90, 33.3);
  assert.equal(budget.scale, 0.875);
  sample(150, 33.3);
  assert.equal(budget.scale, 0.75);
  sample(330, 16.6);
  assert.equal(budget.scale, 0.875);
  sample(330, 16.6);
  assert.equal(budget.scale, 1);
  sample(300, 33.3, false);
  assert.equal(budget.scale, 1);
  budget.sample(1000, true);
  assert.equal(budget.scale, 1);
});


test("held STEP uses direction pressed later in the same simulation tick", () => {
  const input = new InputSystem();
  input.press("guard", "step");
  input.press("right", "pad");
  const frame = input.frameForTick();
  assert.equal(frame.guard, true);
  assert.equal(frame.right, true);
});

test("sustained severe visible frame delays still reduce adaptive quality", () => {
  const budget = new TpsFrameBudget();
  for (let i = 0; i < 150; i += 1) budget.sample(320, true);
  assert.equal(budget.scale, .875);
  for (let i = 0; i < 150; i += 1) budget.sample(320, true);
  assert.equal(budget.scale, .75);
});
