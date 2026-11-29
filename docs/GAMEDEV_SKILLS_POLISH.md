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
