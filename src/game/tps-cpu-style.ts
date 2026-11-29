import type { CpuDifficulty, CpuIntent } from "./cpu-director";
import type { FighterDnaId } from "./fighter-dna";

type Style = Readonly<{
  label: string;
  spacing: number;
  weights: Readonly<Partial<Record<CpuIntent, number>>>;
  counterBias: number;
  evadeBias: number;
}>;
const STYLES: Readonly<Record<FighterDnaId, Style>> = {
  KAIRO: { label: "PRESSURE BOXER", spacing: -.12, counterBias: .01, evadeBias: -.02,
    weights: { JAB: 1.25, STRAIGHT: 1.6, BODY_BLOW: 1.45, POWER: 1.25, APPROACH: 1.3, RETREAT: .75, RISING_KICK: .8 } },
  SERA: { label: "ANGLE STRIKER", spacing: .16, counterBias: -.02, evadeBias: .12,
    weights: { SIDESTEP: 1.7, KICK: 1.45, LOW_KICK: 1.5, RISING_KICK: 1.3, RETREAT: 1.15, POWER: .65, THROW: .8 } },
  VANTA: { label: "COUNTER SPECIALIST", spacing: .20, counterBias: .10, evadeBias: .04,
    weights: { COUNTER: 1.8, BACKFIST: 1.5, GUARD: 1.45, WAIT: 1.2, RETREAT: 1.2, POWER: .7, APPROACH: .85 } },
  AXION: { label: "HEAVY GRAPPLER", spacing: -.22, counterBias: .01, evadeBias: -.06,
    weights: { THROW: 1.8, POWER: 1.8, BODY_BLOW: 1.4, GUARD: 1.2, APPROACH: 1.2, SIDESTEP: .75, JAB: .8, RETREAT: .7 } },
};
const NEUTRAL: Style = { label: "BALANCED", spacing: 0, weights: {}, counterBias: 0, evadeBias: 0 };

export function tpsCpuStyle(id?: FighterDnaId): Style { return id ? STYLES[id] : NEUTRAL; }
export function tpsCpuStyleWeight(id: FighterDnaId | undefined, intent: CpuIntent): number {
  return tpsCpuStyle(id).weights[intent] ?? 1;
}
export function tpsCpuReactionDelay(difficulty: CpuDifficulty): number {
  return difficulty === "EASY" ? 14 : difficulty === "HARD" ? 6 : 10;
}

/** Remove outward steering near the ring edge. Do not alter knockback,
 * attack commitments or collision; this applies only to chosen locomotion. */
export function tpsCpuEdgeSteering(
  x: number, z: number, dx: number, dz: number, limit: number, orbitSign: number,
): { x: number; z: number; corrected: boolean } {
  const radius = Math.hypot(x, z);
  const length = Math.hypot(dx, dz);
  if (length < 1e-8 || radius < limit - .65 || radius < 1e-8) return { x: dx, z: dz, corrected: false };
  const nx = x / radius, nz = z / radius;
  const outward = (dx * nx + dz * nz) / length;
  if (outward <= .02) return { x: dx, z: dz, corrected: false };
  const blend = Math.min(1, Math.max(0, (radius - (limit - .65)) / .5));
  const tangent = (-nz * dx + nx * dz) / length;
  const sign = Math.abs(tangent) > .08 ? Math.sign(tangent) : orbitSign < 0 ? -1 : 1;
  return {
    x: dx - nx * outward * length * blend * 1.3 - nz * sign * blend * length * .65,
    z: dz - nz * outward * length * blend * 1.3 + nx * sign * blend * length * .65,
    corrected: blend > 0,
  };
}
