import type { Tile, ColorGroup } from "./types";

/**
 * 8 Trung Địa biomes (visual theme + region). Each ColorGroup maps 1-1 to a biome.
 * `color` = border/label colour of the region, `roof` = roof/accent colour of buildings.
 * Prices increase from shire (cheapest) to citadel (most expensive).
 */
export type ZoneId =
  | "shire"
  | "eriador"
  | "elven"
  | "dwarven"
  | "rohan"
  | "gondor"
  | "mordor"
  | "citadel";

export const ZONE_META: Record<ZoneId, { label: string; color: string; roof: string }> = {
  shire: { label: "Xứ Shire", color: "#6fbf4a", roof: "#c9a15a" },
  eriador: { label: "Vùng Eriador", color: "#7aa6c2", roof: "#9aa5ad" },
  elven: { label: "Vương quốc Elf", color: "#e7c76a", roof: "#f4ecd2" },
  dwarven: { label: "Thành Người Lùn", color: "#d9822b", roof: "#8a8f99" },
  rohan: { label: "Xứ Rohan", color: "#c2453a", roof: "#d9b66a" },
  gondor: { label: "Gondor", color: "#e6d36a", roof: "#f2f2f2" },
  mordor: { label: "Đất Mordor", color: "#4d9b5a", roof: "#2a1a1a" },
  citadel: { label: "Thành Trì Vĩnh Cửu", color: "#6a5acd", roof: "#ffd76a" },
};

/** colour-group → biome (1-1, affects visuals only, not rules) */
export const GROUP_ZONE: Record<ColorGroup, ZoneId> = {
  brown: "shire",
  lightblue: "eriador",
  pink: "elven",
  orange: "dwarven",
  red: "rohan",
  yellow: "gondor",
  green: "mordor",
  darkblue: "citadel",
};

/** Group metadata: colour = biome colour, display label (Vietnamese) */
export const GROUP_META: Record<ColorGroup, { color: string; label: string; zone: ZoneId }> = {
  brown: { color: ZONE_META.shire.color, label: ZONE_META.shire.label, zone: "shire" },
  lightblue: { color: ZONE_META.eriador.color, label: ZONE_META.eriador.label, zone: "eriador" },
  pink: { color: ZONE_META.elven.color, label: ZONE_META.elven.label, zone: "elven" },
  orange: { color: ZONE_META.dwarven.color, label: ZONE_META.dwarven.label, zone: "dwarven" },
  red: { color: ZONE_META.rohan.color, label: ZONE_META.rohan.label, zone: "rohan" },
  yellow: { color: ZONE_META.gondor.color, label: ZONE_META.gondor.label, zone: "gondor" },
  green: { color: ZONE_META.mordor.color, label: ZONE_META.mordor.label, zone: "mordor" },
  darkblue: { color: ZONE_META.citadel.color, label: ZONE_META.citadel.label, zone: "citadel" },
};

const street = (
  index: number,
  name: string,
  group: ColorGroup,
  price: number,
  rents: [number, number, number, number, number, number],
  houseCost: number,
): Tile => ({ index, kind: "street", name, group, price, rents, houseCost });

const railroad = (index: number, name: string): Tile => ({
  index,
  kind: "railroad",
  name,
  price: 200,
});

const utility = (index: number, name: string): Tile => ({
  index,
  kind: "utility",
  name,
  price: 150,
});

/** Classic 40-tile board, Middle-earth theme. Index 0 = start, laid out counter-clockwise along the four sides. */
export const BOARD: Tile[] = [
  { index: 0, kind: "go", name: "Bag End – Khởi hành" },
  street(1, "Hobbiton", "brown", 60, [2, 10, 30, 90, 160, 250], 50),
  { index: 2, kind: "community", name: "Cuộn thư Gandalf" },
  street(3, "Bywater", "brown", 60, [4, 20, 60, 180, 320, 450], 50),
  { index: 4, kind: "tax", name: "Cống nạp Sauron", taxAmount: 200 },
  railroad(5, "Grey Havens"),
  street(6, "Bree", "lightblue", 100, [6, 30, 90, 270, 400, 550], 50),
  { index: 7, kind: "chance", name: "Quả cầu Palantír" },
  street(8, "Weathertop", "lightblue", 100, [6, 30, 90, 270, 400, 550], 50),
  street(9, "Trollshaws", "lightblue", 120, [8, 40, 100, 300, 450, 600], 50),
  { index: 10, kind: "jail", name: "Hầm ngục Dol Guldur" },
  street(11, "Rivendell", "pink", 140, [10, 50, 150, 450, 625, 750], 100),
  utility(12, "Lò rèn Mithril"),
  street(13, "Lothlórien", "pink", 140, [10, 50, 150, 450, 625, 750], 100),
  street(14, "Woodland Realm", "pink", 160, [12, 60, 180, 500, 700, 900], 100),
  railroad(15, "Argonath"),
  street(16, "Moria", "orange", 180, [14, 70, 200, 550, 750, 950], 100),
  { index: 17, kind: "community", name: "Cuộn thư Gandalf" },
  street(18, "Iron Hills", "orange", 180, [14, 70, 200, 550, 750, 950], 100),
  street(19, "Erebor", "orange", 200, [16, 80, 220, 600, 800, 1000], 100),
  { index: 20, kind: "parking", name: "Quán Ngựa Tung Vó (Prancing Pony)" },
  street(21, "Edoras", "red", 220, [18, 90, 250, 700, 875, 1050], 150),
  { index: 22, kind: "chance", name: "Quả cầu Palantír" },
  street(23, "Fangorn", "red", 220, [18, 90, 250, 700, 875, 1050], 150),
  street(24, "Helm's Deep", "red", 240, [20, 100, 300, 750, 925, 1100], 150),
  railroad(25, "Bree Gate"),
  street(26, "Osgiliath", "yellow", 260, [22, 110, 330, 800, 975, 1150], 150),
  street(27, "Pelargir", "yellow", 260, [22, 110, 330, 800, 975, 1150], 150),
  utility(28, "Suối Ent"),
  street(29, "Dol Amroth", "yellow", 280, [24, 120, 360, 850, 1025, 1200], 150),
  { index: 30, kind: "gotojail", name: "Con Mắt Sauron" },
  street(31, "Minas Morgul", "green", 300, [26, 130, 390, 900, 1100, 1275], 200),
  street(32, "Cirith Ungol", "green", 300, [26, 130, 390, 900, 1100, 1275], 200),
  { index: 33, kind: "community", name: "Cuộn thư Gandalf" },
  street(34, "Gorgoroth", "green", 320, [28, 150, 450, 1000, 1200, 1400], 200),
  railroad(35, "Black Gate"),
  { index: 36, kind: "chance", name: "Quả cầu Palantír" },
  street(37, "Minas Tirith", "darkblue", 350, [35, 175, 500, 1100, 1300, 1500], 200),
  { index: 38, kind: "tax", name: "Thuế Cổng Đen", taxAmount: 100 },
  street(39, "Barad-dûr", "darkblue", 400, [50, 200, 600, 1400, 1700, 2000], 200),
];

export const JAIL_INDEX = 10;
export const GO_SALARY = 200;
export const JAIL_FINE = 50;
export const MAX_JAIL_TURNS = 3;
export const START_CASH = 1500;
export const AUCTION_INCREMENT = 10;
/** Gold the One Ring bearer pays to the bank at the start of each of their turns */
export const RING_CORRUPTION = 20;

export function tileAt(index: number): Tile {
  return BOARD[index];
}

export function groupIndices(group: ColorGroup): number[] {
  return BOARD.filter((t) => t.kind === "street" && t.group === group).map(
    (t) => t.index,
  );
}

export function mortgageValue(index: number): number {
  return Math.floor((BOARD[index].price ?? 0) / 2);
}

/** Unmortgaging costs 110% of the mortgage value (rounded up to 10) */
export function unmortgageCost(index: number): number {
  return Math.ceil((mortgageValue(index) * 1.1) / 10) * 10;
}
