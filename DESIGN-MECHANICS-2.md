# MECHANICS ROUND 2 — Buffs, World Events, Game Master, Smarter AI

Read DESIGN.md + DESIGN-MECHANICS.md first. Same rules: `src/game/**` stays pure TS (clone → mutate → return),
every visible change emits a structured `GameEvent` (ctx.emit), all tunables live in `balance.ts`, Vietnamese text.
Inspiration (ideas only, do NOT copy code; mine-monopoly is GPL):
- FatPaper-1874/mine-monopoly (cloned at `_candidates/ref/mine-monopoly`): Buff/Modifier system (timed status effects with
  tags), programmable chance cards, map events, character skills. See `packages/types/interfaces/game/action-system/*`
  and `apps/client/src/core/worker/class/action-system/*`.
- intrepidcoder/monopoly (`_candidates/ref/monopoly/ai.js`): reference AI hooks (buy/trade/auction/debt decisions).
- b2developer/MonopolyNEAT (`_candidates/ref/MonopolyNEAT`): evolving AI by self-play tournaments (Tournament.cs,
  NeuralPlayer.cs). We do a lightweight version: evolve a WEIGHT VECTOR of the heuristic AI.

## WP-A  Engine: Buffs + Race passives + World events + Game Master (owner: engine agent)
Files owned: types.ts, engine.ts, cards.ts, balance.ts, NEW buffs.ts, NEW worldEvents.ts, NEW director.ts, scripts/*test*.ts.
1. **Buff system** (`buffs.ts`): `Buff {id, kind, tag, rounds, stacks, source}` stored in `Player.buffs`. Ticks down once per
   round of the owner's turn start. Kinds (at least 8, all with rules + Vietnamese label/desc in a table):
   e.g. `courage` (+25% army power), `shadow` (-25% army power, can't cast), `fog` (cannot be scouted / invaded targets
   random stance), `feast` (pass-Go income x1.5), `plague` (pay 20/round), `sanctuary` (immune to rent AND siege 2 rounds),
   `haste` (+1 die step / extra move), `cursedGold` (rent you receive halved). Helpers: addBuff, hasBuff, tickBuffs,
   buffMult(player, stat). Emit GameEvents `buff` {player, kind, rounds, added:boolean}.
2. **Cards**: extend cards.ts CardEffect with `{kind:"buff", buff, rounds}` and `{kind:"worldEvent"}`; add >= 8 new chance/
   community cards that grant/curse buffs (keep the existing ones).
3. **Race passives** (5 races: hobbit0, elf1, dwarf2, wizard3, orc4): one small always-on passive each (e.g. dwarf: -20%
   build cost; elf: scouting free; hobbit: Ring corruption halved + 1 free jail escape; wizard: +1 PP per round; orc:
   +1 free militia per round). Table in units.ts or hero.ts; shown in UI later via exported `RACE_PASSIVE` {name, desc}.
4. **World events** (`worldEvents.ts`): a global rule modifier active for 3 rounds, e.g. Mùa đông (movement dice -1 step,
   rent -20%), Mùa gặt (rent +25%), Chiến tranh (recruit cost -30%, battles loss cap +), Bóng tối dâng (Nazgûl moves 2),
   Trăng sáng (all spells cost -1 PP). `GameState.worldEvent: {id, roundsLeft} | null`; GameEvent `worldEvent`.
5. **Game Master director** (`director.ts`, deterministic, no LLM): called at start of each round. Looks at state and may
   trigger a world event or catch-up aid: if one player owns > 45% of total net worth ("kẻ dẫn đầu") -> "Con Mắt Sauron
   dõi theo": leader gets `shadow` buff or pays tithe; if a player is poorest and < 35% of average -> "Gandalf viện trợ":
   gold + `courage`. If no events for 8 rounds -> random world event. Also emits narrator line event `narrate` {text}
   (Vietnamese Tolkien-flavoured one-liners, 25+ lines table). Goal: shorter games, fewer snowballs, avg rounds ~50-70,
   ring wins 15-25%.
6. Tests: extend scripts (new `scripts/buff-test.ts`) — buffs tick/expire, stacking rules, passives applied, world event
   duration, director triggers (construct states by hand). simulate 100 games must still pass invariants.
Do NOT touch ai.ts beyond keeping it compiling; do NOT touch UI/fx (a UI agent follows).

## WP-B  AI: Personalities + evaluation + trade/auction + self-play evolution (owner: AI agent)
Files owned: src/game/ai.ts (may split into src/game/ai/*.ts), NEW src/game/aiWeights.ts, NEW scripts/evolve-ai.ts,
scripts/simulate.ts (AI options only). Do NOT edit engine.ts/types.ts except adding optional PlayerConfig.ai fields
(`personality?: PersonalityId; difficulty?: 0|1|2`) and Player.personality (additive, tell the orchestrator).
1. **Weights vector** `AiWeights` (≈20–30 numbers): property-value factors (group completion bonus, colour group priority,
   war value of tile, price sensitivity), cash reserve, build aggressiveness, recruit spending share, invade win-prob
   threshold, spell preferences per spell, trade greed, auction bid cap multiplier, ring ambition, risk. Defaults hand-tuned.
2. **4 personalities** with distinct weight offsets + Vietnamese name/desc/emoji exported as `PERSONALITIES`:
   Chiến binh (aggressive invader), Thương gia (builder/trader/auctions), Pháp sư (spells/ring/PP), Thủ thành (turtle:
   garrisons/stances/wards). Assigned per AI seat (default round-robin, or from config). **3 difficulties**: Dễ (noisy
   decisions, 15% random misplays), Vừa, Khó (champion weights, no noise).
3. **Decision quality** (inspired by intrepidcoder ai.js): auction bidding from a value model (not just price), proactive
   trade proposals that complete a colour group when both sides gain (existing findWinWinTrade — improve), mortgage/sell
   order when in debt (lowest-yield first), jail decisions, don't buy when cash would drop below reserve unless group completing.
4. **NEAT-lite evolution** `scripts/evolve-ai.ts`: (mu+lambda) evolution strategy over AiWeights. Fitness = win-rate in
   4-player headless games with seat rotation vs baseline/hall-of-fame opponents (use the same engine, `simulate` style,
   seeded RNG, 40–80 games per candidate/generation, ~15–25 generations; keep wall-clock total < 25 min; run it in the
   background and poll). Write champion to `src/game/aiWeights.ts` (CHAMPION_WEIGHTS) + a log `scripts/evolve-log.txt`.
   Report champion vs default baseline win-rate over 200 fresh games (target >= 55% vs 3 baseline AIs, 25% = equal).
5. Keep `npx tsx scripts/war-test.ts`, magic-test.ts and `npm run simulate -- 1 100` passing; AI must still never get stuck
   (every game ends, no invalid actions).
Wait: WP-A adds buffs/world events concurrently. First build everything on current mechanics; the orchestrator will send a
follow-up to integrate buff/world-event awareness and to re-run the final evolution after WP-A lands.
