import {
  cloneInput,
  EMPTY_INPUT,
  type ActionButton,
  type DirectionButton,
  type InputAction,
  type InputFrame,
} from "./types";
import {
  collapseDirectionTransitions,
  directionOfInput,
  directionToInput,
  quantizeDirection,
  type DigitalDirection,
} from "./virtual-pad";

type InputOwner = number | string;
const ACTION_BUTTONS: readonly ActionButton[] = ["punch", "kick", "guard"];
const DIRECTION_BUTTONS: readonly DirectionButton[] = ["left", "right", "up", "down"];
type TapDirections = Pick<InputFrame, DirectionButton>;

export class InputBuffer {
  private readonly maxLength: number;
  private readonly samples: InputFrame[] = [];

  constructor(maxLength = 36) {
    this.maxLength = maxLength;
  }

  push(input: InputFrame): void {
    this.samples.push(cloneInput(input));
    if (this.samples.length > this.maxLength) this.samples.shift();
  }

  latest(): InputFrame {
    return cloneInput(this.samples.at(-1) ?? EMPTY_INPUT);
  }

  previous(): InputFrame {
    return cloneInput(this.samples.at(-2) ?? EMPTY_INPUT);
  }

  wasPressed(button: ActionButton, window = 10): boolean {
    const start = Math.max(0, this.samples.length - window);
    for (let i = start; i < this.samples.length; i += 1) {
      const current = this.samples[i]?.[button] ?? false;
      const previous = this.samples[i - 1]?.[button] ?? false;
      if (current && !previous) return true;
    }
    return false;
  }

  hadDirection(direction: DirectionButton, window = 10): boolean {
    const start = Math.max(0, this.samples.length - window);
    return this.samples.slice(start).some((sample) => sample[direction]);
  }

  consecutiveDirection(direction: DirectionButton, minimum = 2): boolean {
    let count = 0;
    for (let index = this.samples.length - 1; index >= 0; index -= 1) {
      if (!this.samples[index]?.[direction]) break;
      count += 1;
      if (count >= minimum) return true;
    }
    return false;
  }

  directionHistory(window = 18): DigitalDirection[] {
    const start = Math.max(0, this.samples.length - window);
    return this.samples.slice(start).map(directionOfInput);
  }

  directionTransitions(window = 18): DigitalDirection[] {
    return collapseDirectionTransitions(this.directionHistory(window));
  }

  hasDirectionTap(direction: DirectionButton, window = 14): boolean {
    const target: DigitalDirection = direction === "left" ? "LEFT" : direction === "right" ? "RIGHT" : direction === "up" ? "UP" : "DOWN";
    const history = this.directionHistory(window);
    // A target direction appearing at the start of the sampled window is the
    // first tap; a later neutral/other direction opens the second tap.
    let released = true;
    let taps = 0;
    for (const current of history) {
      if (current !== target) released = true;
      if (current === target && released) {
        taps += 1;
        released = false;
      }
    }
    return taps >= 2;
  }

  clear(): void {
    this.samples.length = 0;
  }
}

export class CommandParser {
  static parse(
    frame: InputFrame,
    buffer: InputBuffer,
    facing: number,
  ): string | null {
    if (frame.punch && frame.kick) return "POWER";
    if (frame.punch && frame.guard) return "COUNTER";
    if (frame.kick && frame.guard) return "THROW";

    const toward: DirectionButton = facing >= 0 ? "right" : "left";
    const back: DirectionButton = facing >= 0 ? "left" : "right";
    if (frame.kick && (buffer.consecutiveDirection(toward, 2) || buffer.hasDirectionTap(toward, 14))) return "DASH_KICK";
    if (frame.punch && buffer.hadDirection(back, 8)) return "BACKFIST";
    if (frame.punch && buffer.hadDirection(toward, 8)) return "STRAIGHT";
    if (frame.punch && frame.down) return "BODY_BLOW";
    if (frame.kick && frame.down) return "LOW_KICK";
    if (frame.kick && frame.up) return "RISING_KICK";
    if (frame.punch) return "PUNCH";
    if (frame.kick) return "KICK";
    return null;
  }
}

export class InputSystem {
  private readonly owners = new Map<InputAction, Set<InputOwner>>();
  private keyboardCleanup: (() => void) | null = null;
  private readonly pendingTaps = new Map<ActionButton, TapDirections[]>();
  private lastTick = cloneInput(EMPTY_INPUT);
  private gamepadDirection: DigitalDirection = "NEUTRAL";
  private gamepadIndex: number | null = null;

  constructor() {
    for (const action of [
      "left",
      "right",
      "up",
      "down",
      "punch",
      "kick",
      "guard",
    ] as InputAction[]) {
      this.owners.set(action, new Set());
    }
  }

  press(action: InputAction, owner: InputOwner): void {
    const owners = this.owners.get(action);
    if (!owners || owners.has(owner)) return;
    const wasHeld = owners.size > 0;
    owners.add(owner);
    if (!wasHeld && ACTION_BUTTONS.includes(action as ActionButton)) {
      const button = action as ActionButton;
      const { left, right, up, down } = this.frame();
      const taps = this.pendingTaps.get(button) ?? [];
      // Bound the latch: rapid taps can survive a render gap without storing a
      // long macro that would play after the player has stopped touching.
      if (taps.length < 2) taps.push({ left, right, up, down });
      this.pendingTaps.set(button, taps);
    }
  }

  release(action: InputAction, owner: InputOwner): void {
    this.owners.get(action)?.delete(owner);
  }

  releaseOwner(owner: InputOwner): void {
    for (const entries of this.owners.values()) entries.delete(owner);
  }

  frame(): InputFrame {
    return {
      left: this.isPressed("left"),
      right: this.isPressed("right"),
      up: this.isPressed("up"),
      down: this.isPressed("down"),
      punch: this.isPressed("punch"),
      kick: this.isPressed("kick"),
      guard: this.isPressed("guard"),
    };
  }

  /**
   * Fixed-step action sampling for TPS. A press/release entirely between two
   * simulation ticks still produces one edge, with the direction at press time.
   * Held state remains live; distinct retriggers get one intervening release.
   * Existing frame() remains a non-consuming held-state query for other modes.
   */
  frameForTick(): InputFrame {
    const frame = this.frame();
    let direction: TapDirections | undefined;
    for (const button of ACTION_BUTTONS) {
      const taps = this.pendingTaps.get(button);
      if (!taps?.length) continue;
      if (this.lastTick[button]) {
        frame[button] = false;
        continue;
      }
      const tap = taps.shift();
      frame[button] = true;
      // A held STEP is a modifier: direction can be pressed after STEP in
      // the same tick. Only a released STEP tap needs its old direction.
      if (button !== "guard" || !this.isPressed("guard")) direction ??= tap;
      if (!taps.length) this.pendingTaps.delete(button);
    }
    if (direction) for (const button of DIRECTION_BUTTONS) frame[button] = direction[button];
    this.lastTick = cloneInput(frame);
    return frame;
  }

  /** Standard gamepad: left stick / D-pad, south or west = ATTACK,
   * east or right shoulder = STEP. Uses the same owner-aware action path. */
  pollGamepad(pads?: ArrayLike<Gamepad | null>): void {
    try {
      const available = pads ?? (typeof navigator !== "undefined" ? navigator.getGamepads?.() : undefined);
      let pad: Gamepad | null = null;
      if (available) {
        for (let index = 0; index < available.length; index += 1) {
          const candidate = available[index];
          if (candidate?.connected && candidate.mapping === "standard") {
            pad = candidate;
            if (candidate.index === this.gamepadIndex) break;
          }
        }
      }
      if (!pad || pad.index !== this.gamepadIndex) {
        this.releaseOwner("standard-gamepad");
        this.gamepadDirection = "NEUTRAL";
        this.gamepadIndex = pad?.index ?? null;
      }
      if (!pad) return;
      const pressed = (index: number) => Boolean(pad.buttons[index]?.pressed);
      const dx = Number(pressed(15)) - Number(pressed(14));
      const dy = Number(pressed(12)) - Number(pressed(13));
      const digital = dx !== 0 || dy !== 0;
      this.gamepadDirection = quantizeDirection(
        digital ? dx : (pad.axes[0] ?? 0),
        digital ? dy : -(pad.axes[1] ?? 0),
        1, this.gamepadDirection, 0.24,
      );
      const frame = directionToInput(this.gamepadDirection);
      frame.punch = pressed(0) || pressed(2);
      frame.guard = pressed(1) || pressed(5);
      for (const action of [...DIRECTION_BUTTONS, ...ACTION_BUTTONS]) {
        if (frame[action]) this.press(action, "standard-gamepad");
        else this.release(action, "standard-gamepad");
      }
    } catch {
      this.releaseOwner("standard-gamepad");
      this.gamepadIndex = null;
      this.gamepadDirection = "NEUTRAL";
    }
  }

  isPressed(action: InputAction): boolean {
    return (this.owners.get(action)?.size ?? 0) > 0;
  }

  clear(): void {
    for (const entries of this.owners.values()) entries.clear();
    this.pendingTaps.clear();
    this.lastTick = cloneInput(EMPTY_INPUT);
    this.gamepadDirection = "NEUTRAL";
    this.gamepadIndex = null;
  }

  attachKeyboard(target: Document = document): () => void {
    const keyMap: Record<string, InputAction> = {
      arrowleft: "left",
      a: "left",
      arrowright: "right",
      d: "right",
      arrowup: "up",
      w: "up",
      arrowdown: "down",
      s: "down",
      j: "punch",
      z: "punch",
      k: "kick",
      x: "kick",
      l: "guard",
      c: "guard",
      " ": "guard",
    };
    const onKey = (event: KeyboardEvent, pressed: boolean) => {
      const action = keyMap[event.key.toLowerCase()];
      if (!action) return;
      event.preventDefault();
      const owner = `keyboard:${event.code || event.key.toLowerCase()}`;
      if (pressed && !event.repeat) this.press(action, owner);
      else if (!pressed) this.release(action, owner);
    };
    this.keyboardCleanup?.();
    const clearOnBlur = () => this.clear();
    target.defaultView?.addEventListener("blur", clearOnBlur);
    const down = (event: KeyboardEvent) => onKey(event, true);
    const up = (event: KeyboardEvent) => onKey(event, false);
    target.addEventListener("keydown", down, { passive: false });
    target.addEventListener("keyup", up, { passive: false });
    this.keyboardCleanup = () => {
      target.removeEventListener("keydown", down);
      target.removeEventListener("keyup", up);
      target.defaultView?.removeEventListener("blur", clearOnBlur);
    };
    return this.keyboardCleanup;
  }

  destroy(): void {
    this.keyboardCleanup?.();
    this.keyboardCleanup = null;
    this.clear();
  }
}
