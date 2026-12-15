// Self-contained checks for the war system (units / combat / war).
// Usage: npx tsx scripts/war-test.ts   (prints measured balance numbers, throws on failure)
import assert from "node:assert/strict";
import { createGame } from "../src/game/engine";
import { BOARD } from "../src/game/board";
import { ARMY_CAP, BATTLE_ROUNDS, SCOUT_COST, WAR_HOME_GROUND, WAR_LOSS_RATE } from "../src/game/balance";
import { resolveBattle, estimateBattle, type BattleInput } from "../src/game/combat";
import {
  CLASS_MULT,
  LOSS_ORDER,
  TACTIC_VS_STANCE,
  UNITS,
  getUnit,
  mergeSquad,
  recruitableUnits,
  removeUnits,
  squadsPower,
  squadsTotal,
  takeUnits,
  type UnitDef,
} from "../src/game/units";
import {
  armyCapacity,
  canRecruit,
  garrisonCapacity,
  invade,
  recruit,
  scout,
  setStance,
  shouldOfferSiege,
  startProtection,
  tickProtection,
  unitCount,
} from "../src/game/war";
import type { GameState, Rng, Squad, Stance, Tactic, UnitClass } from "../src/game/types";
import type { ZoneId } from "../src/game/board";

// ------------------------------------------------------------------ helpers

/** mulberry32 (same as scripts/simulate.ts) */
function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ALL_UNIT_IDS = Object.keys(UNITS).sort();

function randomArmy(rng: Rng, targetPower: number): Squad[] {
  let army: Squad[] = [];
  let power = 0;
  while (power < targetPower) {
    const id = ALL_UNIT_IDS[Math.floor(rng() * ALL_UNIT_IDS.length)];
    army = mergeSquad(army, id, 1);
    power += getUnit(id).power;
  }
  return army;
}

function countBy(list: Squad[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const q of list) out[q.unit] = (out[q.unit] ?? 0) + q.count;
  return out;
}

function assertValidSquads(list: Squad[], label: string): void {
  for (const q of list) {
    assert.ok(Number.isInteger(q.count), `${label}: count không nguyên (${q.count})`);
    assert.ok(q.count >= 0, `${label}: count âm (${q.count})`);
    assert.ok(q.unit in UNITS, `${label}: đơn vị lạ ${q.unit}`);
  }
}

function makeInput(
  rng: Rng,
  overrides: Partial<BattleInput> = {},
): BattleInput {
  const tactics: Tactic[] = ["charge", "flank", "barrage"];
  const stances: Stance[] = ["shieldwall", "counter", "skirmish"];
  return {
    tile: 1,
    attacker: 0,
    defender: 1,
    attArmy: randomArmy(rng, 10 + rng() * 110),
    defGarrison: randomArmy(rng, 10 + rng() * 110),
    tactic: tactics[Math.floor(rng() * 3)],
    stance: stances[Math.floor(rng() * 3)],
    fortLevel: Math.floor(rng() * 6),
    attHeroLevel: 1 + Math.floor(rng() * 5),
    defHeroLevel: 1 + Math.floor(rng() * 5),
    ...overrides,
  };
}

/** Full invariant check of one battle result against its input. */
function checkBattle(input: BattleInput, res: ReturnType<typeof resolveBattle>): void {
  assert.ok(res.rounds.length >= 1 && res.rounds.length <= BATTLE_ROUNDS, "số vòng không hợp lệ");
  assert.equal(res.captured, res.winner === "attacker");
  assert.equal(res.captured, squadsTotal(res.defSurvivors) === 0 && squadsTotal(res.attSurvivors) > 0);
  assertValidSquads(res.attSurvivors, "attSurvivors");
  assertValidSquads(res.defSurvivors, "defSurvivors");

  // survivors = start - sum(losses), per unit id
  const attStart = countBy(input.attArmy);
  const defStart = countBy(input.defGarrison);
  const attLost: Record<string, number> = {};
  const defLost: Record<string, number> = {};
  for (const r of res.rounds) {
    assert.ok(r.roll[0] >= 2 && r.roll[0] <= 12 && r.roll[1] >= 2 && r.roll[1] <= 12, "tổng 2d6 ngoài 2-12");
    assert.ok(Number.isFinite(r.attPower) && r.attPower >= 0, "attPower không hợp lệ");
    assert.ok(Number.isFinite(r.defPower) && r.defPower >= 0, "defPower không hợp lệ");
    assertValidSquads(r.attLosses, "attLosses");
    assertValidSquads(r.defLosses, "defLosses");
    for (const [k, v] of Object.entries(countBy(r.attLosses))) attLost[k] = (attLost[k] ?? 0) + v;
    for (const [k, v] of Object.entries(countBy(r.defLosses))) defLost[k] = (defLost[k] ?? 0) + v;
  }
  const attEnd = countBy(res.attSurvivors);
  const defEnd = countBy(res.defSurvivors);
  for (const id of new Set([...Object.keys(attStart), ...Object.keys(attEnd)])) {
    assert.equal(attEnd[id] ?? 0, (attStart[id] ?? 0) - (attLost[id] ?? 0), `survivors bên công sai (${id})`);
  }
  for (const id of new Set([...Object.keys(defStart), ...Object.keys(defEnd)])) {
    assert.equal(defEnd[id] ?? 0, (defStart[id] ?? 0) - (defLost[id] ?? 0), `survivors bên thủ sai (${id})`);
  }
}

// ------------------------------------------------------------------ 1. units / class counters

function section(name: string): void {
  console.log(`\n== ${name}`);
}

const CLASSES: UnitClass[] = ["inf", "spear", "archer", "cav", "siege"];

section("1. Class counters and roster");
assert.ok(CLASS_MULT.archer.spear > 1, "archer phải khắc spear");
assert.ok(CLASS_MULT.spear.cav > 1, "spear phải khắc cav");
assert.ok(CLASS_MULT.cav.archer > 1, "cav phải khắc archer");
for (const c of CLASSES) {
  const beatsAll = CLASSES.filter((d) => d !== c).every((d) => CLASS_MULT[c][d] > 1);
  assert.ok(!beatsAll, `lớp ${c} khắc tất cả các lớp khác`);
}
console.log("  counters: archer>spear, spear>cav, cav>archer; không lớp nào khắc hết");

for (const u of Object.values(UNITS) as UnitDef[]) {
  assert.ok(u.zones.length >= 1, `${u.id} không có biome`);
  assert.ok(Math.abs(u.cost - 5 * u.power) <= 1, `${u.id}: cost ${u.cost} không ≈ 5 x power ${u.power}`);
}
const ZONES: ZoneId[] = ["shire", "eriador", "elven", "dwarven", "rohan", "gondor", "mordor", "citadel"];
for (const z of ZONES) {
  const n = recruitableUnits(z).length;
  assert.ok(n >= 2 && n <= 3, `biome ${z} có ${n} đơn vị (cần 2-3)`);
}
console.log("  roster: cost ≈ 5 x power, 2-3 units per biome");

// tactic table: every stance has one tactic it beats and one it loses to
const stances: Stance[] = ["shieldwall", "counter", "skirmish"];
for (const st of stances) {
  const vals = (["charge", "flank", "barrage"] as Tactic[]).map((t) => TACTIC_VS_STANCE[t][st]);
  assert.ok(Math.max(...vals) === 1.25 && Math.min(...vals) === 0.8, `bảng thế trận sai cho ${st}`);
}
assert.equal(TACTIC_VS_STANCE.charge.shieldwall, 0.8);
assert.equal(TACTIC_VS_STANCE.barrage.shieldwall, 1.25);
console.log("  tactic table: 0.8 / 1.0 / 1.25 per stance (softened from 0.75 / 1.3)");

// squad helpers are immutable and correct
{
  const base: Squad[] = [{ unit: "ranger", count: 2 }];
  const merged = mergeSquad(base, "ranger", 3);
  assert.deepEqual(base, [{ unit: "ranger", count: 2 }], "mergeSquad không được sửa đầu vào");
  assert.deepEqual(merged, [{ unit: "ranger", count: 5 }]);
  const t = takeUnits([{ unit: "dwarf_catapult", count: 2 }, { unit: "shire_militia", count: 2 }], 3, true);
  assert.deepEqual(t.taken, [{ unit: "shire_militia", count: 2 }, { unit: "dwarf_catapult", count: 1 }]);
  assert.equal(squadsPower(removeUnits([{ unit: "shire_militia", count: 2 }], 1, true)), 5);
  assert.equal(LOSS_ORDER[0], "inf");
  console.log("  squad helpers: immutable merge, front-first removal");
}

// ------------------------------------------------------------------ 2. battle invariants

section("2. 2000 random battles: invariants and determinism");
{
  const rng = mulberry32(20261214);
  for (let i = 0; i < 2000; i++) {
    const input = makeInput(rng);
    const snapshot = JSON.stringify(input);
    const seed = 1000 + i;
    const res = resolveBattle(input, mulberry32(seed));
    assert.equal(JSON.stringify(input), snapshot, "resolveBattle đã sửa input");
    checkBattle(input, res);
    const again = resolveBattle(input, mulberry32(seed));
    assert.equal(JSON.stringify(again), JSON.stringify(res), "không deterministic với cùng seed");
  }
  // edge cases: empty garrison and empty army
  const empty = makeInput(mulberry32(1), { defGarrison: [] });
  const r0 = resolveBattle(empty, mulberry32(3));
  assert.equal(r0.captured, squadsTotal(empty.attArmy) > 0);
  assert.ok(r0.rounds.length === 1);
  const noAtt = makeInput(mulberry32(2), { attArmy: [] });
  const r1 = resolveBattle(noAtt, mulberry32(4));
  assert.equal(r1.captured, false);
  assert.ok(r1.rounds.length >= 1);
  console.log("  2000 battles: counts >= 0, survivors = start - losses, <= 3 rounds, deterministic, input untouched");
  console.log("  edge cases: empty garrison captured in 1 round, empty army never captures");

  // cav vs archers with a neutral tactic should be clearly favoured (cav beats archer 1.75x)
  const est = estimateBattle(
    makeInput(mulberry32(7), {
      attArmy: [{ unit: "rohan_rider", count: 2 }],
      defGarrison: [{ unit: "hobbit_archer", count: 2 }],
      tactic: "flank",
      stance: "shieldwall",
      fortLevel: 0,
      attHeroLevel: 1,
      defHeroLevel: 1,
    }),
  );
  assert.ok(est.ratio > 1.5, `estimateBattle: kỵ binh phải áp đảo cung thủ (ratio ${est.ratio.toFixed(2)})`);
  // siege deals 0.6x to everything: 2 catapults vs 2 militia must be weaker than raw power suggests
  const siegeEst = estimateBattle(
    makeInput(mulberry32(8), {
      attArmy: [{ unit: "dwarf_catapult", count: 2 }],
      defGarrison: [{ unit: "shire_militia", count: 2 }],
      tactic: "flank",
      stance: "shieldwall",
      fortLevel: 0,
    }),
  );
  assert.ok(siegeEst.ratio < 1, "máy bắn đá (0.6x) không được mạnh hơn dân quân khi không có thành");
}

// ------------------------------------------------------------------ 3. balance Monte Carlo

section("3. Balance (Monte Carlo, random mixed armies, fort 0, heroes lv1)");
function winRate(
  n: number,
  attP: number,
  defP: number,
  tactic: Tactic,
  stance: Stance,
  fortLevel = 0,
  seedBase = 99991,
): number {
  let wins = 0;
  for (let i = 0; i < n; i++) {
    const rng = mulberry32(seedBase + i * 7919);
    const att = randomArmy(rng, attP);
    const def = randomArmy(rng, defP);
    const res = resolveBattle(
      { tile: 1, attacker: 0, defender: 1, attArmy: att, defGarrison: def, tactic, stance, fortLevel, attHeroLevel: 1, defHeroLevel: 1 },
      rng,
    );
    if (res.captured) wins++;
  }
  return wins / n;
}

const N = 4000;
const P = 60;
const eq = winRate(N, P, P, "flank", "shieldwall");
const strong = winRate(N, P * 1.5, P, "flank", "shieldwall");
const fortEq = winRate(N, P, P, "flank", "shieldwall", 2);
console.log(`  equal power, neutral tactic (flank vs shieldwall): attacker wins ${(eq * 100).toFixed(1)}%  (target 35-50%)`);
console.log(`  1.5x attacker power, neutral tactic:                 attacker wins ${(strong * 100).toFixed(1)}%  (target > 75%)`);
console.log(`  equal power, fort level 2 (for reference):           attacker wins ${(fortEq * 100).toFixed(1)}%`);
for (const st of stances) {
  const good = (["charge", "flank", "barrage"] as Tactic[]).find((t) => TACTIC_VS_STANCE[t][st] === 1.25)!;
  const bad = (["charge", "flank", "barrage"] as Tactic[]).find((t) => TACTIC_VS_STANCE[t][st] === 0.8)!;
  const wg = winRate(N, P, P, good, st);
  const wb = winRate(N, P, P, bad, st);
  console.log(
    `  vs ${st.padEnd(10)} counter ${good.padEnd(7)} ${(wg * 100).toFixed(1)}%  wrong ${bad.padEnd(7)} ${(wb * 100).toFixed(1)}%  diff ${((wg - wb) * 100).toFixed(1)} pts (target >= 10)`,
  );
  assert.ok(wg - wb >= 0.1, `thế trận ${st}: chênh lệch tactic chỉ ${((wg - wb) * 100).toFixed(1)} điểm`);
}
assert.ok(eq >= 0.35 && eq <= 0.5, `cân bằng: công 50/50 thắng ${(eq * 100).toFixed(1)}%`);
assert.ok(strong > 0.75, `cân bằng: công mạnh 1.5x thắng ${(strong * 100).toFixed(1)}%`);
console.log(`  tuned constants: WAR_LOSS_RATE=${WAR_LOSS_RATE}, WAR_HOME_GROUND=${WAR_HOME_GROUND}`);

// ------------------------------------------------------------------ 4. war functions on a hand-built state

section("4. Recruit / stance / scout / protection / capture on a hand-built state");
const rng = mulberry32(4242);
const s: GameState = createGame(
  [
    { name: "Frodo", isAI: false, race: 0 },
    { name: "Legolas", isAI: true, race: 1 },
  ],
  rng,
);
const SHIRE = 1; // Hobbiton (shire)
const BYWATER = 3; // shire
assert.equal(BOARD[SHIRE].group, "brown");
s.players[0].position = SHIRE;
s.players[0].cash = 1000;
s.tiles[SHIRE].owner = 0;

// recruit
assert.equal(canRecruit(s, 0, "hobbit_archer", 2, "garrison"), null);
assert.match(canRecruit(s, 0, "troll_siege", 1, "army") ?? "", /không chiêu mộ/, "sai biome vẫn cho mua");
assert.match(canRecruit(s, 0, "hobbit_archer", 7, "garrison") ?? "", /đầy/, "vượt sức chứa đồn trú");
assert.equal(garrisonCapacity(0), 6);
assert.equal(garrisonCapacity(2), 14);
assert.equal(armyCapacity(1), ARMY_CAP, "sức chứa đạo quân cố định (redesign)");
assert.equal(armyCapacity(3), ARMY_CAP, "cấp tướng không còn đổi sức chứa");
assert.equal(recruit(s, 0, "hobbit_archer", 2, "garrison"), null);
assert.equal(s.players[0].cash, 1000 - 60);
assert.deepEqual(s.tiles[SHIRE].garrison, [{ unit: "hobbit_archer", count: 2 }]);
assert.equal(s.events.at(-1)?.type, "recruit");
assert.equal(recruit(s, 0, "shire_militia", 2, "army"), null);
assert.equal(unitCount(s.players[0].army), 2);
assert.equal(s.players[0].cash, 1000 - 60 - 50);
s.players[0].cash = 10;
assert.match(canRecruit(s, 0, "shire_militia", 1, "army") ?? "", /vàng/);
s.players[0].cash = 1000;
s.tiles[SHIRE].houses = 2; // garrison capacity 9
assert.equal(canRecruit(s, 0, "hobbit_archer", 6, "garrison"), null);
s.tiles[SHIRE].houses = 0;
console.log("  recruit: zone, cash, capacity checks; cash and squads updated; recruit event emitted");

// stance
assert.equal(setStance(s, 0, "counter"), null);
assert.equal(s.tiles[SHIRE].stance, "counter");
assert.equal(s.events.at(-1)?.type, "stance");
s.players[0].position = BYWATER; // unowned tile
assert.ok(setStance(s, 0, "skirmish") !== null, "đổi thế trận khi không đứng trên ô của mình");
s.players[0].position = SHIRE;
console.log("  stance: owner-only, event emitted");

// protection
s.tiles[SHIRE].protectedRounds = 0;
startProtection(s, SHIRE, rng);
const prot = s.tiles[SHIRE].protectedRounds;
assert.ok(prot >= 1 && prot <= 3, "bảo hộ phải 1-3 vòng");
const protEv = s.events.find((e) => e.type === "protect");
assert.ok(protEv && protEv.type === "protect" && protEv.rounds === prot);
tickProtection(s);
assert.equal(s.tiles[SHIRE].protectedRounds, Math.max(0, prot - 1));
for (let i = 0; i < 5; i++) tickProtection(s);
assert.equal(s.tiles[SHIRE].protectedRounds, 0, "bảo hộ không được âm");
console.log(`  protection: rolled ${prot} round(s), ticks down to 0 and stops`);

// siege offer + scouting
s.players[1].position = SHIRE;
s.players[1].army = [];
assert.equal(shouldOfferSiege(s, 1, SHIRE), false, "không có quân thì không được vây hãm");
s.players[1].army = [{ unit: "elf_archer", count: 3 }];
s.tiles[SHIRE].protectedRounds = 2;
assert.equal(shouldOfferSiege(s, 1, SHIRE), false, "ô đang được bảo hộ");
s.tiles[SHIRE].protectedRounds = 0;
assert.equal(shouldOfferSiege(s, 1, SHIRE), true);
s.tiles[SHIRE].mortgaged = true;
assert.equal(shouldOfferSiege(s, 1, SHIRE), false, "ô thế chấp");
s.tiles[SHIRE].mortgaged = false;

// redesign: only Elves (race 1) scout for free; everyone else pays SCOUT_COST. Hero level is always 1.
s.pending = { type: "siege", tile: SHIRE, owner: 0, scouted: null };
s.players[1].race = 0; // Hobbit: not an Elf, must pay
s.players[1].hero.level = 1;
const cashBefore = s.players[1].cash;
assert.equal(scout(s, 1), null);
assert.equal(s.players[1].cash, cashBefore - SCOUT_COST);
assert.equal(s.pending?.type === "siege" && s.pending.scouted, "counter");
assert.ok(scout(s, 1) !== null, "do thám hai lần");
s.pending = { type: "siege", tile: SHIRE, owner: 0, scouted: null };
s.players[1].race = 1; // Elf: free scouting
const cashElf = s.players[1].cash;
assert.equal(scout(s, 1), null);
assert.equal(s.players[1].cash, cashElf, "Tinh Linh do thám miễn phí");
s.pending = { type: "siege", tile: SHIRE, owner: 0, scouted: null };
s.players[1].race = 0;
s.players[1].hero.level = 3; // hero level no longer grants free scouting
const cash3 = s.players[1].cash;
assert.equal(scout(s, 1), null);
assert.equal(s.players[1].cash, cash3 - SCOUT_COST, "cấp tướng không còn cho do thám miễn phí");
console.log("  scouting: free only for Elves, otherwise SCOUT_COST; hero level does not matter");

// capture with overflow: 10 elf archers vs empty garrison; capacity of Hobbiton is 6 (houses 0)
s.pending = { type: "siege", tile: SHIRE, owner: 0, scouted: null };
s.tiles[SHIRE].garrison = [];
s.tiles[SHIRE].owner = 0;
s.players[1].army = [{ unit: "elf_archer", count: 10 }];
s.players[1].position = SHIRE;
s.players[1].cash = 5000;
s.phase = "roll";
let wins = 0;
const hooks = { onWin: () => wins++, onLose: () => {} };
const cap = invade(s, 1, "flank", mulberry32(5), hooks);
assert.deepEqual(cap, { outcome: "captured", rentDue: false });
assert.equal(wins, 1, "hook onWin không được gọi");
assert.equal(s.tiles[SHIRE].owner, 1);
assert.equal(s.tiles[SHIRE].stance, "shieldwall");
assert.equal(s.pending, null);
assert.equal(s.phase, "action");
assert.equal(unitCount(s.tiles[SHIRE].garrison), 6, "đồn trú phải giữ đúng sức chứa");
assert.equal(unitCount(s.players[1].army), 4, "phần dư phải quay về đạo quân");
assert.ok(s.tiles[SHIRE].protectedRounds >= 1, "chiếm xong phải có bảo hộ");
const kinds = s.events.map((e) => e.type);
assert.ok(kinds.includes("battle") && kinds.includes("capture") && kinds.includes("protect"));
assert.equal(s.lastBattle?.captured, true);
console.log("  capture: ownership, shieldwall reset, overflow 4 back to army, protect + capture events");

// failed invasion: 1 militia vs 30 archers -> held, rent due, pending kept, army halved
s.tiles[BYWATER].owner = 0;
s.tiles[BYWATER].garrison = [{ unit: "hobbit_archer", count: 30 }];
s.tiles[BYWATER].stance = "counter";
s.tiles[BYWATER].houses = 0;
s.players[1].position = BYWATER;
s.players[1].army = [{ unit: "shire_militia", count: 1 }];
s.pending = { type: "siege", tile: BYWATER, owner: 0, scouted: null };
let lost = 0;
const held = invade(s, 1, "charge", mulberry32(9), { onLose: () => lost++ });
assert.deepEqual(held, { outcome: "held", rentDue: true });
assert.equal(lost, 1, "hook onLose không được gọi");
assert.equal(s.tiles[BYWATER].owner, 0, "chủ đất không đổi");
assert.ok(s.pending !== null && s.pending.type === "siege", "pending phải giữ lại khi giữ thành");
assert.equal(s.lastBattle?.captured, false);
assert.ok(unitCount(s.tiles[BYWATER].garrison) >= 1);
console.log("  held: owner unchanged, rentDue=true, pending kept, onLose hook fired");

// invalid invade throws
assert.throws(() => invade(s, 0, "flank", mulberry32(1)), /phải đứng trên ô|không có cuộc vây hãm|không hợp lệ|ô không thuộc/);
console.log("  invalid invade throws");

console.log("\nPASS: war-system checks and balance targets all satisfied.");
