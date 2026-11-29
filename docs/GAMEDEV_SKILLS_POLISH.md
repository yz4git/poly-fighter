# Gamedev skills upgrade — TPS polish

Source: https://github.com/gamedev-skills/awesome-gamedev-agent-skills (Apache-2.0).
Applied guidance, not an installation of the full upstream package. Engine remains Three.js r185;
do not blindly copy r187-only APIs. Existing authored models, 232 techniques, hitboxes, 60 Hz
combat, AI counterplay and touch layout remain the baseline.

## Implemented
- input-systems: discrete action latch at the simulation boundary; bounded two-press queue,
  press-time direction, separate keyboard aliases/owners, clear on blur and pause, standard
  gamepad left stick/D-pad; south/west = ATTACK, east/right shoulder = STEP. Gamepad is
  for combat; menus are still touch/mouse/keyboard.
- performance-optimization: observe actual render intervals, report average ms, slow-frame
  fraction, draw calls and triangles in canvas data attributes. NORMAL on touch devices
  steps render ratio through 100%, 87.5%, 75% after sustained misses; three healthy windows
  before recovery. LOW/HIGH remain explicit. No changes to combat ticks or hit timing.
- game-feel / game-ui-ux: delayed damage trail, health meter semantics, pause/resume/title
  screen, reduced-motion CSS for HUD transitions and warning animation.
- audio-design: shared gain/compressor, immediate mute ramp, ended-node disconnection,
  cleanup of delayed notes on disable/destroy. No new music or external assets.
- lifecycle / PWA: no hidden or paused combat/render catch-up; versioned network-first
  cache refuses to cache errors and never returns HTML for failed model/script fetches.

## Stage 2 — tactical individuality and camera
- ai-behavior-trees-utility-ai: retain the existing fixed-step decision state machine and
  weight its existing utility candidates by character: KAIRO pressure boxer, SERA angle
  striker, VANTA counter specialist, AXION heavy grappler. Weights are preferences, not
  exclusive move sets; default generic director remains compatible with legacy callers.
- Styled TPS CPU reaction checks wait for 14/10/6 observed ticks (easy/normal/hard) and spend
  only one reactive roll per observed strike. Existing telegraph, recovery, habit and
  counterplay rules remain in charge. This is not a blanket delay on all CPU decisions.
- Ring-edge steering redirects outward voluntary locomotion, never knockback or committed
  attack motion. Character spacing offsets are small and only affect the neutral spacing
  fallback, not attack reach.
- game-feel / camera-systems: reuse the shared core impact coordinate for the additional
  spectacle, remove the second normal FOV override, apply exponential final-attack smoothing,
  and honor camera shake OFF / OS reduced motion in both camera layers. Pooled effects still
  expire while motion is off.
- Added four targeted regression cases (style, observed reaction, edge steering, camera FX
  lifecycle) in tests/tps-cpu-style.test.ts. Runtime balance and visual quality still require
  CI artifacts and real device playtesting.

## Stage 3 — arena art and lighting
- create-game-assets / threejs-materials-lighting: retain a dark sci-fi sports arena, use
  navy brushed panel surfaces, restrained brass service markers and warm-neutral key /
  cool rim lighting. Preserve the radius, camera and character rig.
- Original deterministic 512x512 sRGB albedo (mipmaps, linear filtering) is generated
  at scene construction; no external asset or network request. Standard material replaces
  the floor's clearcoat. The floor owns and disposes its map.
- Add a platform skirt, lower service apron, 32 perimeter fixtures and a distant industrial
  skyline. Batch repeated fixtures, towers, window bands, original horizon pillars/beacons
  and radial lines. Arena-factory static renderables go from 42 to 15 by object count
  (not measured GPU draw calls). All opaque props stay beyond the floor or below it.
- Original 64x64 alpha contact mask replaces hard discs; shadow opacity and spread depend
  on actual airborne height rather than an arbitrary pulse. No additional shadow pass.
- Atmosphere allocation covers HIGH from initialization; quality changes control draw range.
  Preserve ACES tone mapping, no full-screen postprocessing or new dynamic lights.
- Three regression tests cover texture determinism/color space, soft shadow falloff,
  instanced placement and disposal. Visual approval and device profiling are pending.
- All new art is original procedural code in tps-arena-surface.ts. Character meshes and
  animation clips are unchanged in this stage.

## Stage 4 — locomotion, foot planting and pose continuity
- TPS visual updates now use a distinct monotonic 60 Hz pose timestamp for every
  simulation step, including multiple catch-up ticks per display frame. Rendering
  and camera FX keep their separate render clock. Rematches clear imported mixer,
  gait, planting, transition history and reaction residue.
- Imported TPS pose history and walk foot locking now happen after final root yaw
  and host presentation layers, rather than before the CPU's final turn. Non-TPS
  callers retain the previous pipeline. Authored attack support legs remain untouched.
- Gait phase follows a continuously blended effective stride and uses a single
  smoothed heading, instead of sector-snapped stride with an independent heading.
- Bake bounded pelvis support-foot transfer, trunk counterrotation, guarded arm
  rhythm and posture into all eight directional locomotion clips. The clip-cache
  key distinguishes the new authored locomotion. Existing strike/throw clips and
  the gameplay-tick contact timeline are not rewritten.
- Four regression cases cover gait continuity, weight-transfer curves, separate
  fixed-tick pose timestamps and the preserved strike contact/overtravel contract.
  The timestamp test exercises the clock contract, not a browser replay. Actual
  foot drift, pose quality and device frame pacing still need rendered audits.

## Stage 5 — strike authoring and character material integrity
- The baked skeleton clip grid now explicitly includes each registered authored
  contact and contact-exit key, even when it falls between the ordinary samples.
  The timeline still maps the same gameplay ticks to the same contact event.
- Imported punch corrections favor the source strike hand at contact instead of
  translating that endpoint with extra pelvis motion. Existing arm IK remains
  reach-limited, so this is a target, not proof of zero error.
- The throw clip loads, reaches maximum grip at the authored contact, then
  releases and returns to the same ready hand positions. No throw damage/reach
  or gameplay frame data changed.
- Per-fighter outfit vertex colors now use private geometry, rather than
  mutating shared cached GLTF geometry. Dispose private meshes, follower materials
  and cloned skeletons while retaining shared source geometry.
- Imported surface roughness/metalness differentiates matte cloth, skin, hair,
  leather and armor while retaining the low-poly art style and authored palette.
  Weighted body colors retain their existing dedicated outfit material.
- Three regression cases cover event sampling, throw grip/release, and color
  isolation. No new meshes, Blender source clips, photoreal textures or measured
  performance claim in this stage. Review actual WebGL captures before merge.

## Regression gates
- npm run test:rules (including tests/tps-input-frame-budget.test.ts).
- npm run lint; npm run build; npm run test:ci:postbuild.
- Existing TPS WebGL visual/kick audit; inspect real artifact PNGs before production merge.
- iPhone Safari landscape: rapid attack taps and directional branches, two simultaneous
  fingers, pause/resume and app switching; Bluetooth controller; PWA refresh; compare
  normal vs explicit high/low. Read canvas data-frame-ms, data-slow-frame-fraction,
  data-render-scale, data-draw-calls and data-triangles during a sustained match.
- 60 FPS is a target (16.67ms), not a measured result until a device test.
- No claim of improved art/animation/AI balance without visual/playtest evidence.

## Next quality gates
Compare fixed input replays and character silhouette, hit readability, CPU decisions and
frame-time percentiles against main. Preserve existing combo/counter/guard tests; tune
one variable at a time, and do not sacrifice foot contact, hit geometry or mobile HUD
readability for effects. This is a review branch, not a release.
