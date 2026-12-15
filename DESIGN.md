# Middle-earth Monopoly — DESIGN CONTRACT (read fully before touching code)

Project: fork of `haskaomni/monopoly-3d` (MIT, keep LICENSE). A 3D Monopoly-style game re-themed as a
Lord-of-the-Rings-inspired fantasy world. Stack: Vite + React 19 + TypeScript + three.js via
@react-three/fiber + drei + GSAP + zustand. Also installed: `@react-three/postprocessing`, `postprocessing`,
`@fontsource/cinzel`, `@fontsource/cinzel-decorative`, `@fontsource/crimson-text`.
**DO NOT run `npm install` / edit package.json** (the orchestrator owns dependencies; ask in your report if you need one).

## Golden rules
1. **Reuse, don't rewrite.** Modify the existing files in place. Keep exported names/signatures that other files import unless your task says otherwise.
2. **Engine purity:** `src/game/**` is pure TypeScript — never import three/react/gsap there. Presentation (animation, FX, sound) lives in `src/components`, `src/fx`, `src/ui`, `src/store.ts`.
3. **No external binary assets** (no .glb/.png/.mp3 downloads). Everything procedural: three.js geometry, canvas-generated textures, WebAudio-synthesised sound, CSS. Fonts come from the installed @fontsource packages (import the css in `src/main.tsx` only — owner: UI agent).
4. **All user-visible text in Vietnamese** (tiếng Việt có dấu). Code identifiers/comments in English. Replace every leftover Chinese string in files you own.
5. **Performance:** target 60fps on a laptop iGPU. Use InstancedMesh for repeated props, limit shadow-casting lights to 1, cap particles (~2000 total), reuse geometries/materials (module-level or useMemo), dispose nothing that is shared. No per-frame allocations in `useFrame`.
6. You only edit the files you OWN (listed in your task). If you need a change in someone else's file, do not edit it — put it in your final report under "REQUESTS". Reading any file is fine.
7. Other agents are editing other files at the same time, so `npx tsc -b` may show errors in files you don't own — ignore those, but your own files must be error-free. Verify with `npx tsc -b 2>&1 | head -40` (filter to your files). Never leave your files in a non-compiling state.
8. Final report (≤ 25 lines): what changed (file list), how to see it, known gaps, REQUESTS for other owners. No long code dumps.

## Theme: Middle-earth-inspired board (indices/kinds/prices stay as in the base; only names/flavour change)
Board = 40 tiles, index 0 = start, counter-clockwise (see `src/components/positions.ts`).
8 biomes ↔ 8 ColorGroups (already wired in `src/game/board.ts`: `ZONE_META`, `GROUP_ZONE`, `GROUP_META`):

| ColorGroup | ZoneId  | Region / tiles (3 tiles, brown & darkblue have 2)         | 3D look |
|------------|---------|-----------------------------------------------------------|---------|
| brown      | shire   | Hobbiton, Bywater                                         | green rolling hills, round hobbit doors, mushroom lanterns, timber cottages |
| lightblue  | eriador | Bree, Weathertop, Trollshaws                              | grey-blue stone, ruined watchtower, mist, pine |
| pink       | elven   | Rivendell, Lothlórien, Woodland Realm                     | golden leaf-trees (mallorn), white curved arches, glowing lanterns |
| orange     | dwarven | Moria, Iron Hills, Erebor                                 | carved stone halls, forge glow, anvils, gold piles |
| red        | rohan   | Edoras, Fangorn, Helm's Deep                              | thatched halls, banners, wooden palisade, stone keep |
| yellow     | gondor  | Osgiliath, Pelargir, Dol Amroth                           | white stone towers, blue-silver banners, harbour |
| green      | mordor  | Minas Morgul, Cirith Ungol, Gorgoroth                     | black spires, red glow, ash, lava cracks |
| darkblue   | citadel | Minas Tirith, Barad-dûr                                   | tiered white city / dark tower with the Eye |

Special tiles (Vietnamese flavour names, agent in charge of data picks final strings):
go = "Bag End – Khởi hành" (collect 200 gold) · community = "Cuộn thư Gandalf" · chance = "Quả cầu Palantír" ·
tax tiles = "Cống nạp Sauron" / "Thuế Cổng Đen" · 4 railroads = havens/gates (Grey Havens, Argonath, Bree Gate, Black Gate) ·
2 utilities = "Lò rèn Mithril" & "Suối Ent" · jail (10) = "Hầm ngục Dol Guldur" · free parking (20) = "Quán Ngựa Tung Vó (Prancing Pony)" ·
gotojail (30) = "Con Mắt Sauron" · currency = "đồng vàng" (symbol ◈ or "vàng", pick one, be consistent).
Houses (levels 1-4) → watchtower/outpost growth; level 5 (hotel) → castle/fortress. Presentation per biome.

## Playable pieces (5, ids 0-4, keep the count and `pieces` store mapping)
0 Hobbit (curly hair, big feet, small) · 1 Elf (tall, pointed ears, cloak) · 2 Dwarf (beard, axe, helmet) ·
3 Wizard (pointed hat, staff with glowing orb) · 4 Orc (horned helm, cleaver, hunched). Procedural geometry, ~1-2 cm… i.e. each piece ≈ the size of the current ones, each with a distinct silhouette, idle bob animation and the owner's player colour as an accent (cloak/sash/banner).

## Gameplay twist: The One Ring (engine owner implements; rest of the team only reads it)
- State: `GameState.ringBearer: number | null` (already declared). Ring enters the game via a Chance card ("Chiếc Nhẫn Duy Nhất"). Drawing it when someone else holds it STEALS it (event ring/stolen).
- Bearer perks: pays **half rent** (rounded up) ("vô hình"). Bearer drawbacks: **corruption**: pays 20 gold to the bank at the start of each of their turns (event ring/corruption); if bearer cannot afford it the ring is lost: ringBearer=null (event ring/lost) and it returns to the deck.
- Landing on "Con Mắt Sauron" (gotojail) while bearing the Ring also loses it (ring/lost).
- The AI must handle everything with no deadlock; `npm run simulate -- 1 30` must finish all games.

## Structured events (contract between engine ↔ presentation)
`GameState.events: GameEvent[]` (see `src/game/types.ts`) is replaced after every action, `eventSeq` increments. Engine emits:
move, passGo, buy, build, sellBuilding, rent, tax, card, jail, freed, ring, bankrupt, win. Presentation reacts to these:
- move → piece hops tile-by-tile (existing GSAP hop) with dust/footstep particles.
- rent → **attack cinematic**: payer's piece lunges/strikes the owner's tile (or the owner's guard), coins fly from payer to owner, impact flash + camera shake scaled by amount.
- bankrupt → **knockdown**: the piece is struck, tumbles, fades into ash/smoke; their tiles' banners burn and turn to the creditor's colour.
- build → building rises with scale-bounce + dust ring + sparkles; level 5 shows a magical beam.
- ring events → golden glow trail on the bearer + whispering pulse; stolen = golden streak between players.
- win → fireworks/embers + victory camera orbit.
- dice → carved rune-stone dice tumble (existing Dice.tsx, restyled).

## File ownership (parallel agents)
- **DATA/ENGINE agent:** `src/game/board.ts` (tile names/flavour only; header zone block is already done — don't change ZoneId keys), `src/game/cards.ts`, `src/game/types.ts` (additive only), `src/game/engine.ts`, `src/game/ai.ts`, `scripts/simulate.ts`, `README.md`.
- **WORLD agent:** `src/components/Scene.tsx`, `Board.tsx`, `Tile.tsx`, `City.tsx` (rename content to the Middle-earth diorama; the filename may stay), `CameraRig.tsx`, new files under `src/world/**`.
- **PIECES+FX agent:** `src/components/Piece.tsx`, `Dice.tsx`, `positions.ts` (only if needed), new `src/fx/**` (particles, camera shake, event director, WebAudio `sound.ts`), `src/store.ts` (may add presentation-only state e.g. `fxBus`, `muted`).
- **UI agent:** `src/ui/**`, `src/index.css`, `src/App.tsx`, `src/main.tsx`, `index.html` (title/favicon/meta).

## Style guide
Palette: parchment `#e8d9b0`/`#cdb98a`, aged gold `#c9a227`/`#f2d27a`, dark oak `#2b1d12`/`#3b2a1a`, ink `#14100b`, ember `#e2562b`, elven green `#6fbf4a`, mithril `#cfe3f5`. Headings: Cinzel / Cinzel Decorative; body: Crimson Text. Ornamental borders (CSS gradients, box-shadow inset, SVG filigree inline), runic dividers, subtle vignette. Scene mood: dusk/golden hour with fog and fireflies, not pure night; Mordor corner glows red.

## Board, tiles and landmarks (REDESIGN round 2, supersedes the 3D tile plates, the old table and the square ring)

- **Board is a rectangle** (about 1.75:1; `src/components/positions.ts`): `TILE_W = 3` (top/bottom cards), `CORNER_W = 4.5`
  (corner cells, and the depth of column cards), `ROW_D = 2.5`, `COL_L = 1.72`. Top and bottom rows have 11 cells
  incl. corners; left and right columns have 9 inner cells, each a landscape card (short along the edge). Exports
  `tileCenter`, `tileAnchor`, `inwardDir`, `cellSize`, `houseOffset`, `castleOffset`, `pieceSlotOffset`.
- **Tiles are flat 2D cards** (`src/world/tileCards.ts`): one 2048 px canvas atlas, each card packed at its own size
  (72 px per world unit plus glow margin). Row cards: colour band, name (auto-fit), price strip. Corner and column
  cards: image (or zone glyph) on the left, name and price on the right. Owner glow ring in the margin, owner colour.
  Specials have their own band colour, gold rule and glyph. Cells repaint only when their key changes.
- **Tile images** (optional): `public/tiles/<index>.webp`, listed in `src/world/tileImages.ts` (`TILE_IMAGES`, empty
  until shipped). Shown on corner and column cards only; missing images fall back to zone-colour art with a glyph.
- **Hover / tap info card** (`src/components/Tile.tsx`, `TileInfo`): full name, price, rent, owner, protection.
- **Buildings** (`src/world/buildings.tsx`): levels 1-4 = `prop_hut_thatch` in a row on the lot just OUTSIDE the card
  (outer edge of the ring); level 5 = one `prop_fortress` on the lot centre. Cards never carry buildings.
- **No army, garrison or outpost figures on tiles.** Garrison shows as a count badge. Pieces are drawn at
  (pending: pieces at 0.65 scale and army figures gated to cinematics in `src/components/Piece.tsx` are not yet applied).
- **Corner landmarks** on stone pads diagonal to the corner cells (`src/world/frame.tsx`): 0 Bag End (Go), 10 Helm's
  Deep (Jail), 20 Minas Tirith (Parking), 30 Barad-dur (Eye). Each faces the centre. Oak slab is rectangular
  (`SLAB_HX`, `SLAB_HZ` in `src/world/tileGeo.ts`).
- **Centre yard** (`src/components/City.tsx`): rectangular grass yard, elliptical plaza, Mount Doom at the centre, five
  landmarks spread in a wide rectangle: Meduseld (east), Rivendell (west), Isengard and Tree house (north), Erebor gate
  (south-east). Lothlorien, Moria Gates and Eye of Sauron stay in `public/models` but are not rendered.
- **Camera** (`src/world/cameraMode.ts`, `src/components/CameraRig.tsx`): `fixed` (default) = pitch 66 degrees,
  distance and lens shift from `fixedFit(w, h, fov)` so the board sits between the HUD (70 px top) and the action bar
  (92 px bottom) in landscape; portrait/phone uses larger insets and fits the width. Fixed mode allows pinch/drag
  zoom and pan (clamped), not rotation. `free` = orbit. `setCameraMode` / `getCameraMode` / `subscribeCameraMode` /
  `useCameraMode`, saved in localStorage `mm.cameraMode`.
- **Perf** (DEV probe `window.__mmPerf`): 1440x810 idle 139 draw calls / 149k triangles; all tiles owned with houses
  and castles 141 / 214k. Budget: under 300 calls and 300k triangles.
