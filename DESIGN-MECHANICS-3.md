# REDESIGN ROUND — rule changes (read with DESIGN-REDESIGN.md, DESIGN-MECHANICS.md, DESIGN-MECHANICS-2.md)

Changelog of the engine/AI rules. Source of truth for numbers: `src/game/balance.ts`. Vietnamese player text: `LUAT-CHOI.md`.

## 1. Removed
- **Hero level and XP.** `hero.level` is always 1, `hero.xp` always 0. No `levelUp` events, no XP gains. `heroMult` = 1.
  Field army capacity is the fixed `ARMY_CAP` (16). Garrison capacity is unchanged (6 + 4 x fortress level).
- **Palantír power (PP).** `Player.pp` stays in the type and is always 0. No PP income, no PP gifts, no PP cap.
  The Wizard passive is now a spell discount; the Wizard ultimate is a free extra cast (below).
- **Auto-scout by level.** Only Elves scout for free. Everyone else pays `SCOUT_COST` (30).
- **Level term in the Ring duel.** Duel = plain d6 vs d6; the challenger wins only with a strictly higher roll.

## 2. Ultimates
- Available from the start (`ultimateReady = true` at `createGame`).
- After use: `ultimateReady = false`, `ultimateCooldown = ULTIMATE_COOLDOWN_ROUNDS` (5). Each round change decrements it; at 0 it is ready again.
- Hobbit steal, Elf kill 25%, Dwarf summon 6, Orc summon 8: unchanged.
- **Wizard, "Nhịp Tuyệt Đối":** `freeCastsLeft += 1`. The next spell this turn costs 0 gold and does not use the one-cast-per-turn limit.

## 3. Gold-cost spells
Spells cost gold, not PP. Rules (`src/game/spells.ts`):
- **One cast per turn** (`castThisTurn`), except a free cast (wizard ultimate).
- **Per-spell cooldown** per player (`Player.spellCooldown[spell]`, rounds). Set on cast, decremented at each round change.
- **Price** = base x target scale x wizard discount - moonlight discount, never below 50% of base.
  - Target scale: player targets scale with the target's field army (+up to 50% at 40 units); tile targets scale with the tile price (+up to 50% at 800 gold). Other targets: no scale.
  - Wizard race (Ánh Sáng Palantír): x0.75.
  - Moonlight world event: -30 gold per spell.
- **Tiers:** minor 60-120, medium 150-300, major 350-600 (base cost).
- **Shadow (Bóng Mordor)** still blocks all casting (the turn is lost, as before).

| Spell (id) | Tier | Base gold | Cooldown | Target | Effect | Counter-play |
|---|---|---|---|---|---|---|
| Kết Giới (`ward`) | 1 | 90 | 2 | own tile | Tile protected 2 rounds; tile ward cooldown 6 | Cannot be cast on a protected tile (the protection itself is the counter) |
| Cường Hóa (`empower`) | 1 | 110 | 2 | self | `courage` buff 2 rounds (army +25%) | Shadow cancels courage |
| Lời Nguyền (`hex`) | 1 | 100 | 2 | player | `cursedGold` 3 rounds: rent received halved | Refused on targets with Che chở (`sanctuary`); needs the target to be richer than 1.5x the caster (AI) |
| Màn Sương (`fog`) | 1 | 110 | 2 | self | `fog` 2 rounds: stances of your tiles cannot be scouted; attackers face a random stance | Elves still cannot scout through fog |
| Lá Chắn Ma Pháp (`shield`) | 2 | 170 | 3 | self | `shield` 2 rounds: losses taken in battles x0.7 | Only battle losses; no effect on capture rules |
| Tàng Hình (`invisible`) | 2 | 180 | 3 | self | `invisible` 2 rounds: other players' spells and ultimates cannot target you | Thị Kiến Palantír (`eye`) pierces it and removes it |
| Chữa Lành (`heal`) | 2 | 200 | 3 | self | Units your side lost in your latest battle return to the army (up to capacity) | Needs a battle; the wounded list is replaced by the next battle |
| Đại Bàng (`eagles`) | 2 | 200 | 3 | any tile | Hero teleports to the tile (no pass-Go); the landing is resolved | Cannot be cast while jailed |
| Mê Hoặc (`charm`) | 2 | 200 | 3 | enemy tile | 2 front-rank garrison units switch to your army (refused when the army is full) | Protection blocks it |
| Ngủ Say (`sleep`) | 2 | 210 | 3 | enemy tile | `asleepRounds = 1`: garrison defence power is 0 in battles until the next round change | Protection blocks it |
| Cổng Dịch Chuyển (`teleport`) | 2 | 220 | 3 | player | Target hero moved back 4 tiles; no landing effects for the target | Refused on jailed targets; invisible targets immune |
| Điện Giật (`lightning`) | 2 | 240 | 3 | player | Target field army -20% (rounded up); target's blessings (courage, shield, sanctuary, feast, haste, invisible) removed | Invisible targets immune; keep units in garrisons |
| Động Đất (`earthquake`) | 2 | 240 | 3 | enemy tile | Fortress -1 level | Protection blocks it |
| Hỏa Long (`dragonfire`) | 2 | 260 | 3 | enemy tile | Garrison -40% (rounded up, min 1) | Protection blocks it |
| Balrog (`balrog`) | 3 | 380 | 4 | player | Target field army -35% | Invisible targets immune |
| Thị Kiến Palantír (`eye`) | 3 | 400 | 4 | player | Target skips its next turn; pierces and removes invisibility | Expensive (400 gold, cooldown 4); no spell stops it except the target having no turn to lose |
| Thời Gian Ngưng Đọng (`timeStop`) | 3 | 500 | 6 | self | Caster plays one extra turn right after this one (no round change) | Cost 500 gold and cooldown 6 rounds; the extra turn is not a new round, so Nazgûl and world events do not advance |
| Mưa Sao Băng (`meteor`) | 3 | 580 | 6 | enemy tile | Garrison -60% (rounded up); fortress -1 level | Protection blocks it |

Cooldowns and base costs are in `balance.ts` (`SPELL_COST`, `SPELL_COOLDOWN`). Names, descriptions and icon keys are in `spells.ts` (`SPELL_META`).

Refusals (`canCast`) return a Vietnamese reason. Every spell is refused when the caster lacks the gold, is cooling down, has cast this turn (unless free), or the target is invalid. Protected tiles refuse every tile-hostile spell.

### 3a. `spell` event payloads (for the FX layer)
One event per successful cast: `{ type:"spell", player, spell, targetPlayer, targetTile, cost, value, rounds }`.
`targetPlayer` is set for player-targeted spells, `targetTile` for tile-targeted spells (`eagles`: the landing tile), otherwise null. `value` and `rounds` per spell:

| spell | targetPlayer | targetTile | value | rounds | extra events |
|---|---|---|---|---|---|
| ward | - | tile | protected rounds (2) | 2 | - |
| empower | - | - | 25 (army % bonus) | 2 | `buff` courage |
| hex | target | - | 50 (rent % lost) | 3 | `buff` cursedGold |
| fog | - | - | 2 | 2 | `buff` fog |
| shield | - | - | 30 (loss % reduced) | 2 | `buff` shield |
| invisible | - | - | 2 | 2 | `buff` invisible |
| heal | - | - | units restored | 0 | - |
| eagles | - | landing tile | landing tile | 0 | `move` (dice null), then the landing events |
| charm | - | tile | units moved | 0 | - |
| sleep | - | tile | 1 | 1 | - |
| teleport | target | - | destination tile | 0 | `move` for the target (dice null) |
| lightning | target | - | units killed | 0 | `buff` removals (added=false) for each dispelled blessing |
| earthquake | - | tile | fortress levels removed | 0 | - |
| dragonfire | - | tile | units killed | 0 | - |
| balrog | target | - | units killed | 0 | - |
| eye | target | - | 1 (turns skipped) | 0 | `buff` invisible removal (added=false) if pierced |
| timeStop | - | - | 1 (extra turns) | 0 | - |
| meteor | - | tile | units killed | 0 | - |

## 4. Tax scales with buildings (`src/game/tax.ts`)
- **Rule:** tax = base + `TAX_PER_HOUSE` (4) x houses owned. A castle/fortress counts as 5 house levels. The extra is capped at `TAX_EXTRA_CAP` (160).
- **Applies to:** the two tax tiles (Cống nạp Sauron base 200, Thuế Cổng Đen base 100) and the tax cards (kind `taxHouses`: Palantír "Chiến tranh tàn phá" base 20 + 20/level; Gandalf "Thẩm định thành lũy" base 0 + 30/level).
- **Helpers:** `housesOwned(s, pid)`, `taxBreakdown(s, pid, base, perHouse?)` -> `{base, perHouse, houses, extra, total}`, `taxDue(s, pid, base, perHouse?)` = `total`.
- **Event:** `{ type:"tax", player, amount, base, houses, perHouse, extra }`. `amount` = total. Plague, tithe and the old repair-style charges use the same event, the breakdown fields are optional.
- **AI:** building is judged on the tax it creates. A house on a street is built only when its rent gain (next level minus current) is at least `TAX_PER_HOUSE x TAX_TILE_COUNT` (= 8).

## 4b. Nazgûl (owner rules)

The Nazgûl exists only while someone holds the Ring. Contract: `GameState.nazgul = { tile: number; active: boolean }` (a save without `active` loads as inactive).

- **Spawn:** when the Ring is held and the Nazgûl is inactive (card, duel, any path), it spawns on the tile `NAZGUL_SPAWN_BEHIND` (10) steps behind the bearer, `(bearer.position - 10) mod 40`. Event: `{type:"nazgul", from:t, to:t, attacked:null, spawn:true}`.
- **Despawn:** when the Ring is lost (drop, bankruptcy, jail, game over), `active` becomes false. Event: `{type:"nazgul", from:t, to:t, attacked:null, despawn:true}`.
- **Hand-over:** if the Ring changes hands while active (duel), the Nazgûl keeps its tile and hunts the new bearer. No respawn, no event.
- **Round change:** an active Nazgûl rolls 2d6 (engine rng) and moves that total toward the bearer by the shorter direction. Ring quest doubles the total (`NAZGUL_QUEST_MULT`), and the darkness world event doubles it again. Event: `{type:"nazgul", from, to, attacked:null|bearerId, roll:[d1,d2]}`. An inactive Nazgûl does nothing.
- **Strike:** reaching or passing the bearer's tile attacks it (`attacked` = bearer id): 15% cash, 40% army, 10% chance to drop the Ring.
- Constants: `NAZGUL_SPAWN_BEHIND`, `NAZGUL_CASH_LOSS`, `NAZGUL_ARMY_LOSS`, `NAZGUL_DROP_CHANCE`, `NAZGUL_QUEST_MULT`. `NAZGUL_STEP` was removed.
- Tests: `scripts/nazgul-test.ts`, `scripts/magic-test.ts`, `scripts/buff-test.ts`.

## 5. Moonlight (world event)
Moonlight no longer touches PP. It gives a flat gold discount of `WORLD_MOON_SPELL_DISCOUNT` (30) on every spell.

## 6. AI
- Spells: at most one cast per turn; budget = (cash - reserve) x `spellEagerness`; spells are tried in `SPELL_PRIORITY` (ai.ts). Heal needs 3+ lost units, hex/eye need a rival with 1.5x the caster's cash, empower needs an army of 8+.
- Personality preference: `spellEagerness` offsets in `aiWeights.ts`. Mage casts most (highest eagerness), Merchant least.
- Ultimates: as before; wizard uses its ultimate when it has cash to spend (free extra cast).
- The Ring duel rule: duel when `ringAmbition >= 0` (plain d6, no level term).

## 7. Compatibility notes
- Removed exports: `addXp` (now a no-op), `onGoPass` / `onBuy` (no-ops), `XP_*`, `PP_*`, `WIZARD_PP_*`, `ULTIMATE_RECHARGE_ROUNDS`, `SCOUT_AUTO_LEVEL` (= Infinity, inert), `HERO_MAX_LEVEL` (= 1, inert), `XP_THRESHOLDS` (= [0], inert), `ULTIMATE_MIN_LEVEL` (= 1, inert).
- `SPELL_COST` is now gold (keyed by all 18 spell ids). `SPELL_COOLDOWN` is new.
- `GameEvent.levelUp` is still in the type but is never emitted.
- New optional fields: `Player.ultimateCooldown`, `Player.spellCooldown`, `Player.freeCastsLeft`, `Player.extraTurns`, `Player.woundedUnits`, `TileState.asleepRounds`.
- New buff kinds: `invisible`, `shield` (labels in `buffs.ts` `BUFF_META`).
- `battleModifiers(s, att, def, tile?)` also returns `attLossMult` / `defLossMult`, and `defMult` = 0 for a sleeping tile.
- `armyCapacity()` (hero.ts and war.ts) returns `ARMY_CAP`; the argument is ignored.
- `heroMult()` returns 1; `grantTurnStartPP` is an alias of `beginOwnTurn`.
