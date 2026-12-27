---
name: commercial-game-art-pipeline
description: Use when generating, cutting out, slicing, resizing, or verifying 1930s Fleischer/Broadway Theater (STAGE LAMBS / 戏羊羊) game art assets via the built-in image-generator (Nano Banana) pipeline for stage-lambs.
---

# Commercial Game Art Pipeline (`STAGE LAMBS` / 戏羊羊)

Actionable guide for generating cohesive, print-quality **Direction 2: 1930s Fleischer / Broadway Theater** assets with the built-in `image-generator` (Nano Banana) subagent and post-processing them deterministically with `scripts/process-art-assets.mjs` / `scripts/process-art-assets.py`.

## 1. Visual Identity & Locked Palette

| Role | Hex | Usage |
| --- | --- | --- |
| Primary Ink Outline | `#1b1411` | Organic dark sepia-black fountain-pen contours on all foreground art |
| Stage Velvet Indigo | `#1f2446` / `#2c325e` | Curtains and deep ambient theater shadow |
| Antique Walnut Wood | `#4b2e1e` / `#2d1b12` | Cabinet frame, flat inner panel, floorboards |
| Burnished Brass | `#c99b42` / `#8f6724` | Rivets, marquee rims, filigree, trapdoor arches |
| Aged Cream Parchment | `#f5ead1` / `#e8d4ad` | Blank UI cards, marquee interiors, ticket faces |
| Spotlight Amber | `#ffd875` | Overhead beam glow, marquee bulbs, hit sparkles |
| **Mascot Cream & Mint-Teal** | `#fff4dc` / `#38b8a8` | Original Broadway Sheep Troupe (Jazz Lamb mascot & standard target pops) |
| Golden Fleece Sheep | `#f5b700` / `#ffe066` | High-value Golden Sheep target & rush trumpet |
| Armor Cast-Iron Sheep | `#5c6873` / `#8896a3` | Diving-helmet Armored Sheep (intact & cracked) |
| **Danger Crimson** | `#c92434` | **Strictly monopolized** for Crimson Bomb Sheep hazards & hearts |
| Skill: Freeze | `#4ea8de` | Brass-and-ice magic hourglass |
| Skill: Vortex | `#9b66f2` | Royal-violet magic top hat |
| Skill: Magnet | `#ff6fa5` | Crimson-magenta horseshoe magnet |
| Skill: Rush | `#f5b700` | Gold brass jazz trumpet |
| Skill: Guard | `#27c993` | Emerald-and-brass kite shield |
| Verification Slate | `#1c222e` | Contact-sheet dark backdrop for halo/fringe QA |

## 2. Rendering Grammar

- **Foreground (Characters, Props, UI Trim)**: Bold organic `#1b1411` fountain-pen ink outlines, flat-to-simple vintage three-strip Technicolor cel fills, rubber-hose squash-and-stretch. **NO** modern 3D plastic gloss, **NO** airbrush mud, **NO** neon glow spam.
- **Background (`stage-bg`)**: Traditional cold-press watercolor & gouache paper grain, soft painterly edges, calm central contrast so foreground cel silhouettes read instantaneously on mobile.
- **Zero White Die-Cut Borders**: Never generate white sticker outlines, paper cut-outs, or colored outer halos around isolated sprites or UI pieces. Edges must terminate cleanly on ink (`#1b1411`) or enamel directly against the chroma background.
- **Zero Baked Text**: UI panels, marquees, tickets, ribbons, and buttons must have **completely blank centers** with zero letters, numbers, or icons so DOM Chinese typography renders crisply at any DPI.

## 3. Mascot & IP Originality Rule

Our cast is the **100% ORIGINAL 1930s Broadway Sheep Troupe**, sharing one unified **half-body bust staging grammar** (curved wool/collar hem seated behind the trapdoor wooden sill — **NO legs, NO shoes, NO floating full-body cutouts**):
- **Jazz Lamb** (`target-sheep-idle` / `target-sheep-action`): cheeky warm-cream wool lamb (`#fff6df`) with soft mint-teal underside cel shading (`#8ad8cc`), floppy pale-peach-lined sheep ears, classic pie-cut eyes, a tiny crooked **crimson bow-tie** (`#c92434`), and oversized 4-fingered white cartoon gloves.
- **Golden Fleece Sheep** (`golden-sheep-idle`): glittering antique-gold wool showbiz lamb bust (`#ffe066` / `#f5b700`) wearing a dapper dark-espresso Broadway top hat with brass ribbon band and star-pinned bow-tie.
- **Armored Diver Sheep** (`armor-sheep-intact` / `armor-sheep-cracked`): sturdy ram bust sealed inside a riveted cast-iron diving helmet with curled horns poking through the sides (intact boxer stance) and helmetless ruffled wool with spiral dizzy eyes and orbiting stars (cracked state).
- **Crimson Bomb Sheep** (`hazard-bomb-sheep-idle`): unmistakable danger-crimson (`#c92434`) spherical cartoon bomb with curved black ram horns, dark charred wool collar rim, and a centered overhead braided fuse ending in a consistent jagged golden starburst spark across all 8 frames (never swap to a smooth flame teardrop).

- **NEVER** draw cups, mugs, handles, saucers, or straws.
- Always pass the style anchor image path for **ink, palette, and watercolor texture harmony ONLY**—explicitly forbid copying any cup character.

## 4. Chroma-Key Background Rules

- Default key: completely **flat, solid pure bright green `#00FF00`**.
- Fallback key: solid **pure bright magenta `#FF00FF`** when an asset contains vibrant emerald/lime green near the outer silhouette (e.g., emerald shield edges) so despill never flattens interior greens.
- Full-bleed assets (`stage-bg`, `app-icon`): **NO** green screen—fill the entire canvas edge-to-edge.
- Mandatory prompt constraints for every isolated asset:
  - No gradients, vignette, texture, or lighting falloff on the key background.
  - Zero cast shadows outside the object silhouette.
  - Zero grid lines, cell boxes, labels, or frame numbers.
  - Generous uniform margin on all four sides (nothing touches canvas or neighboring cells).

## 5. Prompt Templates

### A. 4×2 Sprite Sheet Template (8-Frame 2-Beat Rubber-Hose Looping Cel Animation)

Never ask for 8 unrelated sticker poses. Every 8-frame idle sheet must depict **one continuous 2-beat rubber-hose pendulum groove** with compact limb motion, consistent body mass, identical half-body bust cut-off, and smooth incremental transitions (`minConsecutiveIoU >= 0.55`, zero duplicate hold frames):

```text
Authentic 1930s Fleischer Studios / Cuphead hand-inked cel animation sprite sheet in 16:9 widescreen format,
arranged in an invisible evenly spaced 4 columns by 2 rows grid (8 sequential frames, top row F1-F4, bottom row F5-F8).
Subject: [100% ORIGINAL HALF-BODY SHEEP BUST — e.g., warm cream wool (#fff6df) with mint-teal underside cel
shading (#8ad8cc), floppy sheep ears, pie-cut eyes, crooked crimson bow-tie (#c92434), oversized 4-fingered white
cartoon gloves; HALF-BODY BUST ONLY with clean curved waist hem, NO legs, NO shoes, NO trapdoor hole, NO cup/cat].
Keep torso/head centered on the exact same vertical axis and baseline across all 8 cells with consistent mass.
Animation choreography (ONE continuous 2-beat rubber-hose bounce loop, compact limb motion, NO duplicate frames):
- Frame 1 (top-left): Neutral upright pose, bright pie-cut eyes, poised gloves near chest.
- Frame 2 (top-2nd): Slight elastic dip (6-8% shorter), subtle 4-5 deg sway left, ears/accessories trailing.
- Frame 3 (top-3rd): Beat-1 squash bottom (12-14% shorter, puffier), joyful squint/wink variation.
- Frame 4 (top-right): Elastic upward stretch rebound passing center (6-8% taller), secondary follow-through (e.g. hat pop).
- Frame 5 (bottom-left): Tall cheerful bounce peak centered, buoyant silhouette.
- Frame 6 (bottom-2nd): Slight elastic dip (6-8% shorter), subtle 4-5 deg sway right (mirror of Frame 2).
- Frame 7 (bottom-3rd): Beat-2 squash bottom (12-14% shorter), open-eye cheerful grin.
- Frame 8 (bottom-right): Smooth mid-rise recovery (-4 to -6% below neutral) easing cleanly into Frame 1 without duplicating Frame 1.
Style: bold organic dark sepia-black fountain-pen ink outlines (#1b1411), flat vintage three-strip Technicolor fills.
STRICTLY NO white die-cut sticker borders, NO modern 3D gloss, NO text, NO numbers, NO grid lines,
NO boxes, NO cast ground shadows. Generous uniform green margin around every frame so limbs/hats never touch edges.
Background: completely FLAT, SOLID PURE BRIGHT GREEN (#00FF00) chroma-key color edge-to-edge.
```

> Playback target: animation on twos (**10–12 fps**, 83–100 ms/frame) with per-slot randomized phase offset, paused cleanly during `skill-freeze`.

### B. 2×2 Action Keyframe Template (4 Reachable State Poses)

Because input commits immediately on `pointerdown`, never burn a slot on an unreachable `press` hold frame. Allocate the 4 quadrants strictly to visible gameplay states:

- **Top-Left (`F0` — `appear`)**: Spring-out cheering peek held cleanly across the pop-up rise.
- **Top-Right (`F1` — `urgent`)**: Last-30% lifetime nervous glance with blue cartoon sweat-drop and paws raised defensively.
- **Bottom-Left (`F2` — `swell`)**: Puffed-cheek squash-and-puff impact anticipation held briefly before comic burst VFX.
- **Bottom-Right (`F3` — `retreat`)**: Ducking-low cheeky goodbye wave sliding behind the curved brass arch clip.

### C. 9-Slice / Clean Blank UI Panel Template

```text
Single isolated ornate 1930s Broadway carnival theater [PANEL TYPE — marquee placard / ticket card /
ribbon banner / playbill frame / beveled enamel button] in strict flat orthographic front view
(NO perspective tilt, NO angle).
Materials: aged cream parchment (#f5ead1) interior, burnished antique brass (#c99b42) molding and
rivets, dark walnut (#4b2e1e) accents, tiny warm amber corner bulbs where appropriate, crisp dark
sepia-black fountain-pen ink outline (#1b1411).
CRITICAL: Keep the entire central interior rectangle COMPLETELY BLANK, FLAT, and EMPTY for crisp
UI text overlay — strictly NO text, NO letters, NO numbers, NO icons, NO characters anywhere inside.
Uniform symmetrical corners suitable for 9-slice / three-slice stretching.
NO white die-cut borders, NO outer drop shadows. Generous margin on all sides.
Background: completely FLAT, SOLID PURE BRIGHT GREEN (#00FF00) chroma-key color edge-to-edge.
```

## 6. Post-Processing Commands

`image-generator` subagents write generated images to the session artifact directory and have no shell tools. Copy approved raw outputs into `art-src/raw/{ui,sprites}/` from the parent session before slicing. Shipped assets live in `public/art/{bg,ui,sprites}/`, metadata in `art-src/meta/`, and QA contact sheets in `art-src/verify/`.

```bash
# 1. Self-test the pipeline (cutout, despill, anchor-stabilize, auto-seam, continuity verify & bad-border checks)
node scripts/process-art-assets.mjs self-test

# 2. Cut out a single isolated UI panel or skill icon (auto-detects corner #00FF00 / #FF00FF key)
node scripts/process-art-assets.mjs cutout art-src/raw/sprites/skill-freeze.jpg \
  --output public/art/sprites/skill-freeze.webp --trim --padding 8 --despill 2

# 3. Slice & pack a 4x2 sprite sheet into uniform 224x224 RGBA WebP + JSON metadata + #1c222e QA sheet
#    Use --align anchor-stabilize to pin the bottom waist baseline while stabilizing torso X against limb swing,
#    and --auto-seam to snap grid splits onto pure chroma-key gaps when tall hats/sparks cross nominal row lines.
node scripts/process-art-assets.mjs slice-sheet art-src/raw/sprites/target-sheep-idle.jpg \
  --cols 4 --rows 2 --cell-size 224 --padding 8 --align anchor-stabilize --auto-seam \
  --sheet-key target-sheep-idle --fps 11 --quality 86 \
  --output public/art/sprites/target-sheep-idle.webp \
  --meta art-src/meta/target-sheep-idle.json \
  --preview art-src/verify/target-sheep-idle.png

# 4. Resize full-bleed background, board frame, or PWA app icons
node scripts/process-art-assets.mjs resize-webp art-src/raw/ui/stage-bg.jpg \
  --width 720 --height 1280 --mode cover --output public/art/bg/stage-bg.webp
node scripts/process-art-assets.mjs resize-webp art-src/raw/ui/board-frame.jpg \
  --width 668 --height 804 --mode contain --cutout --output public/art/ui/board-frame.webp
node scripts/process-art-assets.mjs resize-webp art-src/raw/ui/app-icon-sheep.jpg \
  --width 512 --height 512 --mode cover --format png --output public/art/icon-512.png
node scripts/process-art-assets.mjs resize-webp art-src/raw/ui/app-icon-sheep.jpg \
  --width 192 --height 192 --mode cover --format png --output public/art/icon-192.png

# 5. Verify shipped sprites for key leaks, white borders, clipping, size budgets, AND metadata continuity gates
node scripts/process-art-assets.mjs verify public/art/sprites/ --max-kb 180 --meta-dir art-src/meta

# 6. Regenerate ES module manifest (auto-exports exact anchorY from cellHeight & padding for every sheet)
node scripts/process-art-assets.mjs manifest --meta-dir art-src/meta \
  --out src/game/render/spriteManifest.js
```

## 7. Ship Checklist

1. Inspect every `#1c222e` contact sheet in `art-src/verify/` visually—confirm smooth 2-beat motion flow, consistent mass, zero green/magenta fringe, zero white sticker halo, zero clipped limbs, and check the header metrics (`coreSpanX <= 4.0`, `maxCoreDX`, `minIoU >= 0.55`, no `dup` static hold pairs).
2. Run `node scripts/process-art-assets.mjs verify public/art/sprites/ --max-kb 180 --meta-dir art-src/meta` with exit code `0`.
3. Regenerate `src/game/render/spriteManifest.js` so `path`, `frames`, `clips`, and `anchorY` match disk 1:1.
4. Update `src/main.js` resource lists, `public/sw.js` `CORE_ASSETS` + cache version, and PWA/HTML copy (`index.html`, `public/manifest.webmanifest`, `src/ui/AppUI.js`) when renaming or changing cast assets.
5. Inspect at least one live rendered gameplay screenshot (`output/e2e/chromium/*.png` after E2E) to verify waist sill seating, curved brass arch clipping, urgent/freeze states, and foreground contrast against the dark alcove interior.
