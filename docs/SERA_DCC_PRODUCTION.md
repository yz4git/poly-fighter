# SERA DCC production contract

Reference: `public/reference/female-turnaround.jpeg` (user-supplied four-view design).
Source rig: bundled Quaternius UBC Superhero Female CC0; keep its bone names, weights and
rest transforms. The reference is an appearance target, not measured 3D scan data.

## Authoring
- Blender is the source of truth. Export a native skinned GLB; no new browser-time anatomy,
  garment projection or hair geometry generation.
- One coherent scalp shell, diagonal hairline and one swept ponytail. No facial boxes or
  detached fringe cylinders. Keep original eyes/eyebrows and build facial planes directly
  on the anatomical source.
- Separate fitted cropped top, belt, split front/back apron, long gloves and boots. Silver
  forearm armor follows its forearm. Reference palette: royal blue, charcoal, steel, dark
  brown hair, warm skin. Preserve exposed shoulders, midriff and upper-thigh bands.
- Use source weights for fitted garments, rigid head weight for hair, pelvis/thigh blends
  for apron. No changes to hitboxes or combat timing.

## Deliverables
Editable .blend, rigged GLB, source/licence manifest, geometry report, orthographic four
views and head closeups. The initial DCC candidate is NOT automatically a release.
Target height 1.68 m; reference triangle target about 11,500 (report actual exported counts);
vertex count depends on glTF seam splitting. Mobile 60fps is a real-device target, not a
claim from headless CI.

## Approval
Compare at matched scale against the supplied reference and in battle. Review head shape,
eyes/nose/mouth, hair silhouette and part, collar, apron, arm guards and boots. Verify skin
weights, bind transforms, topology, material separation and extreme poses. Keep the current
production model until the new source and WebGL runtime pass the visual and motion gates.
No automatic main merge of this experimental DCC candidate. Existing PR #228 is independent.

Methods: upstream create-game-assets and three-d-pipeline, plus threejs-gltf-loading:
https://github.com/gamedev-skills/awesome-gamedev-agent-skills
