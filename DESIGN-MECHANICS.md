# War-of-the-Ring Monopoly — MECHANICS CONTRACT (read with DESIGN.md)

The game keeps Monopoly's skeleton (40 tiles, dice, buy, rent, auction, trade, jail, cards, bankruptcy) and layers a
BFME-inspired war system on top. All types are ALREADY declared in `src/game/types.ts` (Squad, Stance, Tactic,
SpellId, HeroState, BattleResult, TileState.garrison/stance/protectedRounds, Player.race/hero/pp/army/..., Pending
`siege`/`ringDuel`, new GameEvents, new Actions). Do not rename them; additive changes only. Engine code lives in
`src/game/**` and is pure TS (no three/react). State mutation convention = engine.ts: `clone(s)` then mutate the
clone; new modules export functions that MUTATE the passed state `s` in place and push GameEvents through `emit`.
Vietnamese log messages. Numbers below are the starting balance; keep them in ONE tunable constants file
(`src/game/balance.ts`).

## 1. Units, classes and counters (`src/game/units.ts`)
Classes: inf (bộ binh), spear (giáo), archer (cung thủ), cav (kỵ binh), siege (công thành).
`CLASS_MULT[att][def]` = damage multiplier of an attacking class against a defending class (default 1):
spear→cav 1.75, cav→archer 1.75, archer→spear 1.5, inf→archer 1.5, cav→spear 0.5, spear→archer 0.75, archer→cav 0.75,
inf→spear 0.75, inf→siege 1.5, cav→siege 1.5, siege→(any unit) 0.6 but siege ignores 50% of fortress bonus.
No class may beat every other class (add a unit test).
Each biome (ZoneId) recruits 2-3 unit types (Vietnamese names, id string, cls, power, hp, cost, icon emoji):
shire: Hobbit cầm ná (archer), Dân quân Shire (inf) · eriador: Kiểm lâm (archer), Lính canh Bree (spear) ·
elven: Cung thủ Elf (archer, elite), Kiếm sĩ Elf (inf, elite) · dwarven: Rìu thủ Người Lùn (inf, heavy), Máy bắn đá (siege) ·
rohan: Kỵ sĩ Rohirrim (cav), Giáo binh Rohan (spear) · gondor: Lính tháp Gondor (spear), Cung thủ Gondor (archer), Hiệp sĩ Gondor (cav) ·
mordor: Orc chiến binh (inf), Kỵ sĩ Warg (cav), Troll công thành (siege) · citadel: Cận vệ vương (inf, elite), Voi Mûmak (siege, elite).
Base power: inf 5, spear 5, archer 6, cav 8, siege 10 (elite x1.5, heavy x1.3); cost ≈ 5 x power; hp ≈ power.
`recruitableUnits(zone)`. Units are bought only on a tile you OWN and where your hero STANDS (not mortgaged), only that tile's biome units.

## 2. Garrison, stance, capacity
- Each owned tile has `garrison: Squad[]` and a `stance` (default shieldwall). Fortress level = `houses` (0-5, existing build action, also drives rent).
- Garrison capacity (units) = 6 + 4 x fortress level (fort 0 = 6 ... fort 5 = 26). Field army capacity (carried by the hero) = 6 + 4 x hero level.
- Every time the hero stands on his own tile (action phase) he may: `recruit` (to garrison or to army), `setStance` (free), and the existing `build`.
- Stances: shieldwall (Tường khiên), counter (Phản công), skirmish (Tản binh). Hidden from attackers unless scouted.
- **Garrison levy:** at every round change, each owned unmortgaged street whose garrison is below capacity gains 2 units
  of its biome's cheapest unit, +3 per round (up to capacity). Paid recruiting on the tile still buys better units.
- AI recruits at most 3 field-army units per visit and keeps 300 gold in reserve.

## 3. Protection (bảo hộ)
When a tile is BOUGHT (buy/auction) or CAPTURED: roll 1d6, `protectedRounds = protectionRoundsFor(roll)` (`src/game/war.ts`):
1-2 -> 1 round, 3-4 -> 2, 5-6 -> 3 (cap `PROTECT_MAX_ROUNDS` = 3 in balance.ts). Emit `protect`.
`protectedRounds` decreases by 1 whenever a full round passes (when `turnNumber` increments). While > 0 nobody can invade the tile:
landing on it = the normal rent payment (rent logic unchanged, bearer half-rent still applies). Trades keep the remaining protection.

## 4. Landing on an opponent's tile
If tile unmortgaged AND `protectedRounds == 0` AND the lander's `army` has ≥1 unit → `pending = {type:"siege", tile, owner, scouted}`.
Otherwise legacy behaviour (rent immediately). In `siege` the player chooses:
- `payRent` (normal rent) · `scout` (pay SCOUT_COST=30 gold: `scouted = tile.stance`; automatic when hero level ≥ 3) · `invade {tactic}`.

## 5. Battle (`src/game/combat.ts`, pure + deterministic with rng)
`resolveBattle(input, rng): BattleResult` with up to 3 rounds. Each side's power per round:
`sum(count x unit.power x classMultVsOpponentMix) x heroMult x situational`, where classMultVsOpponentMix is the average of
CLASS_MULT vs the opponent's units weighted by their count.
- heroMult = 1 + 0.08 x (level-1).
- Tactic vs Stance multiplier applied to the ATTACKER: stance shieldwall beats charge (x0.8), loses to barrage (x1.25), flank 1.0;
  counter beats flank (x0.8), loses to charge (x1.25), barrage 1.0; skirmish beats barrage (x0.8), loses to flank (x1.25), charge 1.0.
- Defender: x(1 + 0.15 x fortress level) (siege units ignore half of it), x1.10 if the tile belongs to its own... (always true) as "home ground".
- Luck: each round each side rolls 2d6; `BattleRound.roll` stores the two sums (2..12); luck multiplier 0.6 + 0.07 x sum (0.74 … 1.44).
- Losses per round: each side loses units proportional to opponent's power share (min 1 unit if any power), front classes first (inf/spear before archers). A side never loses more than 80% of its current units in one round (min 1 if it has any; WAR_MAX_LOSS_SHARE).
- Winner: defender garrison reaches 0 -> attacker wins & captures (survivors garrison the tile, up to capacity, overflow returns to army; protectedRounds rolled again; XP). Else after round 3 defender holds; attacker's survivors are halved and the hero stays on the tile and pays rent as a consequence.
- Also exported: `estimateBattle(input)` (expected powers, no rng) for AI and for the UI's preview.
- Attacker with no tactic info (defender stance unknown) sees only the garrison composition + estimated range.

## 6. Hero, XP, levels (`src/game/hero.ts`)
XP: pass Go +10, buy +15, win invasion +40, lose invasion +10, survive Nazgûl +10. Level thresholds 0/40/100/180/300 (level 1-5).
Level-up: +3 PP, `levelUp` event, ultimate recharged at level ≥ 3. Hero level feeds heroMult, army capacity and auto-scout (≥3).
Ultimates (`ultimate` action, once, recharge every 3 rounds): Hobbit steal min(150, 20% of a target's cash); Elf kills 25% of a target
player's field army; Dwarf summons 6 free Rìu thủ into own army; Wizard +5 PP; Orc summons 8 free Orc into own army.

## 7. Palantír spells (`src/game/spells.ts`), PP economy
PP is capped at 12 (excess is lost). Damage spells and eye/balrog are cast at most once every two rounds by the AI.
Ward: refused on a tile that is still protected; each tile has a 6-round ward cooldown after a ward (`TileState.wardCooldown`). AI: ward at most once per 6 own turns (wizards every 4) and only when a rival field army of 10+ threatens the tile (`WARD_AI_*` in balance.ts); dragonfire/balrog/earthquake/eye are table-wide windows (every 8/12/16/18 rounds, one rotating caster).
PP: +1 at the start of each own turn, +3 per level up, +1 per won battle. One cast per turn (`castThisTurn`), during the action or roll phase.
eagles (5): teleport own hero to any tile (no pass-Go reward) · earthquake (4): target enemy tile fortress level -1 (min 0) ·
eye (6): target player skips next turn · balrog (7): target player's field army loses 35% ·
ward (5): own tile gets protectedRounds = 2 · dragonfire (5): target enemy tile garrison loses 40% (rounded up, min 1).

## 8. Nazgûl and the Ring (`src/game/nazgul.ts`)
Ring rules from DESIGN.md stay (half rent, corruption 20, card, lost on gotojail).
- Nazgûl token `state.nazgul.tile`. At every round change (turnNumber increments) it moves 4 tiles forward (`NAZGUL_STEP`; x2 while a ringQuest runs);
  if a Ring bearer exists it moves toward the bearer (shortest way along the board) and if it reaches or passes the bearer's tile it ATTACKS:
  bearer loses 15% of cash (to bank, `NAZGUL_CASH_LOSS`), 40% of field army (`NAZGUL_ARMY_LOSS`), and with 10% chance drops the Ring
  (`NAZGUL_DROP_CHANCE`; ringBearer = null, event ring/lost). Event `nazgul`.
- Ring duel: landing on the SAME tile as the Ring bearer (another player) → `pending ringDuel`; `duelForRing` = d6 + hero level for each; the challenger wins ties lose; winner holds the Ring (event ringDuel). `declineRingDuel` is allowed.
- Ring victory: the Orodruin tile is board index 34 (Gorgoroth). The bearer standing there in the action phase may `destroyRing`:
  `ringQuest = {bearer, roundsLeft: 3}`. Each full round roundsLeft--. If the bearer still holds the Ring when it reaches 0: the bearer WINS
  (events ringDestroyed + win, phase gameover). Quest aborts if the bearer loses the Ring (Nazgûl drop, duel, jail, bankruptcy). While the quest runs corruption is doubled.

## 9. AI requirements
Invasion rule: the AI simulates the battle 24 times per tactic/stance pair (local seeded rng, the game rng is untouched) and
invades only when the best tactic's win rate >= 0.6 (>= 0.5 for a Ring bearer or hero level >= 4). Ward only on an own tile
worth >= 200 that a rival hero (field army >= 6) is approaching within 3 tiles. Dragonfire needs a garrison of >= 4 units,
earthquake a fortress of level >= 2.
AI (src/game/ai.ts) must: recruit with spare cash keeping a reserve, set sensible stances, decide payRent vs invade using `estimateBattle`
(invade only on a simulated win rate ≥ 0.6, see the invasion rule below), pick tactics (scout when the tile is worth it), cast spells and use ultimates with simple heuristics,
duel for the Ring when hero level ≥ opponent, destroy the Ring when on Orodruin. No deadlocks: `npm run simulate -- 1 100` must finish all games
with every invariant intact (cash ≥ 0 unless bankrupt, capacities respected, no negative counts).

## 10. Events the presentation layer will animate
protect (shield dome + dice), recruit (units appear), stance, scout (palantír eye), battle (full cinematic from BattleResult.rounds), capture (flag
changes), levelUp, spell (per spell VFX: eagles, earthquake, eye, balrog, ward, dragonfire), ultimate, nazgul (flying wraith on a fell beast), ringQuest, ringDuel, ringDestroyed.

## 11. Engine contract notes (QA round)
- `GameState.stats?: PlayerStats[]` (index = player id), created by `createGame`, optional so older saves still load.
  `PlayerStats = { battlesWon, battlesLost, tilesCaptured, rentPaid, rentReceived, spellsCast }`. battlesWon/Lost count every
  battle a player took part in (attacker or defender); rent counts the amount owed after world/buff modifiers.
- Malformed actions (tile outside 0-39, non-integer or NaN amounts, unknown unit/spell/stance/tactic, malformed offer) are
  ignored: `applyAction` returns the unchanged state.
- Spells cannot be cast while a choice is pending (the shadow buff no longer passes the turn over a pending siege).
- An open trade is re-validated on acceptance; an offer that became invalid is cancelled. An AI counterparty answers a
  trade whoever proposed it.
- A pending debt settles at the end of any action once the debtor's cash covers it (no pay action exists).
- Trades move a tile together with its garrison, stance and remaining protection.
- Save/load: `GameState` is plain JSON (a mid-game JSON round-trip is checked by `scripts/fuzz.ts`). The RNG is NOT part of
  `GameState`: `applyAction(state, action, rng)` takes it as an argument. A reloaded game continues identically only if the
  generator state is saved alongside the state (fuzz.ts does this with its seeded generator). The UI currently passes
  `Math.random`, so a reloaded game rolls different dice.
- The Game Master's aid writes a chronicle line (`📖 Biên niên: ...`) in addition to the narrator line.

## Appendix A. Tuning table (final values; `src/game/balance.ts` unless noted)
| Constant | Final | Was | Notes |
|---|---|---|---|
| `SPELL_COST.ward` | 5 | 3 | PP per ward |
| `WARD_COOLDOWN_ROUNDS` | 6 | 4 | rounds before the same tile can be warded again |
| `WARD_ROUNDS` | 2 | 2 | protection given by a ward |
| `WARD_AI_EVERY_TURNS` | 6 | 3 (ai.ts) | AI ward gate, one per this many own turns |
| `WARD_AI_EVERY_WIZARD` | 4 | 2 (ai.ts) | same, for the Wizard race |
| `WARD_AI_MIN_RIVAL_ARMY` | 10 | 6 (ai.ts) | rival field army that makes a ward worthwhile (balrog keeps 6) |
| `PROTECT_MAX_ROUNDS` | 3 | (implicit) | cap of `protectionRoundsFor(d6)` = ceil(d6/2) |
| `NAZGUL_STEP` | 4 | 4 | tiles per round change (x2 during a ring quest) |
| `NAZGUL_CASH_LOSS` | 0.15 | 0.15 | bearer's cash lost to the bank per attack |
| `NAZGUL_ARMY_LOSS` | 0.4 | 0.4 | field army lost per attack |
| `NAZGUL_DROP_CHANCE` | 0.1 | 0.1 | chance the bearer drops the Ring per attack |
| `WAR_HOME_GROUND` | 1.0 | 1.0 | defender multiplier (raising it to 1.25-1.4 did not change captures) |
| `FORT_DEFENSE_PER_LEVEL` | 0.15 | 0.15 | per fortress level (0.3 tested, no effect on captures) |
| `GARRISON_LEVY_PER_ROUND` | 3 | 3 | units added per round to each owned, unmortgaged street |
| `AI_INVADE_WIN` / `_BOLD` | 0.6 / 0.5 | same | base thresholds; personality offsets in aiWeights.ts (Chiến binh -0.1 / -0.05) |
| `AI_WIN_SAMPLES` | 24 | 24 | local battles per tactic/stance pair |
| `DRAGONFIRE_PERIOD` (ai.ts) | 8 | 8 | table-wide window; 16 tested: fewer casts, same captures |
| `WAR_MAX_LOSS_SHARE` | 0.8 | 0.8 | max share of a side's units lost per round |
| `PP_CAP` | 12 | 12 | palantir power cap |

Measured with `npm run simulate -- 1 100` (seed 1, 4 AI seats, difficulty Vừa):

| Metric | Before | After |
|---|---|---|
| Ward casts per game | 7.53 | 1.86 |
| Battles per game | 9.72 | 10.41 |
| Captures (share of battles) | 95.7% | 96.0% (target 80-90%: not reached, see report) |
| Ring wins | 18 / 100 | 18 / 100 |
| Average rounds | 54.5 | 57.3 |

Personality win rates (`evolve-ai.ts --validate-only --dry`, 200 games each, target 18-33%): Chiến binh 25.5%, Thương gia 27.0%,
Pháp sư 26.5%, Thủ thành 23.5%; champion vs default 24.0% (equal = 25%).
