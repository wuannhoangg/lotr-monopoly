// Central icon registry for the UI: <Icon name="roll" /> renders one icon.
// Most names use the approved RPG set (game-icons.net, CC BY 3.0; files in src/assets/icons, credits in public/CREDITS.md),
// imported raw and recoloured to currentColor. Names without a file fall back to the simple drawn shapes below.
// To swap an icon, change one line in RPG_FILES (or ICON_PATHS for drawn fallbacks); nothing else changes.
import type { ReactElement } from "react";
import rollDice from "../assets/icons/roll_dice.svg?raw";
import cardChance from "../assets/icons/card_chance.svg?raw";
import tradeSvg from "../assets/icons/trade.svg?raw";
import buildHouse from "../assets/icons/build_house.svg?raw";
import buildCastle from "../assets/icons/build_castle.svg?raw";
import castSpell from "../assets/icons/cast_spell.svg?raw";
import endTurn from "../assets/icons/end_turn.svg?raw";
import settingsSvg from "../assets/icons/settings.svg?raw";
import soundMute from "../assets/icons/sound_mute.svg?raw";
import helpSvg from "../assets/icons/help.svg?raw";
import cameraSvg from "../assets/icons/camera.svg?raw";
import expandSvg from "../assets/icons/expand.svg?raw";
import collapseSvg from "../assets/icons/collapse.svg?raw";
import logSvg from "../assets/icons/log.svg?raw";
import spellbookSvg from "../assets/icons/spellbook.svg?raw";
import payGold from "../assets/icons/pay_gold.svg?raw";
import playersPanel from "../assets/icons/players_panel.svg?raw";
import speedSvg from "../assets/icons/speed.svg?raw";
import jailSvg from "../assets/icons/jail.svg?raw";
import heroUltimate from "../assets/icons/hero_ultimate.svg?raw";
import buyProperty from "../assets/icons/buy_property.svg?raw";
import defendRent from "../assets/icons/defend_rent.svg?raw";
import attackSvg from "../assets/icons/attack.svg?raw";
import recruitSvg from "../assets/icons/recruit.svg?raw";
import scoutSvg from "../assets/icons/scout.svg?raw";
import mortgageSvg from "../assets/icons/mortgage.svg?raw";
import sellSvg from "../assets/icons/sell.svg?raw";
import ringSvg from "../assets/icons/ring.svg?raw";
import formationSvg from "../assets/icons/formation.svg?raw";
import spellEagle from "../assets/icons/spell_eagle.svg?raw";
import spellEarthquake from "../assets/icons/spell_earthquake.svg?raw";
import spellPalantir from "../assets/icons/spell_palantir.svg?raw";
import spellBalrog from "../assets/icons/spell_balrog.svg?raw";
import spellWard from "../assets/icons/spell_ward.svg?raw";
import spellDragonFire from "../assets/icons/spell_dragon_fire.svg?raw";
import spellEmpower from "../assets/icons/spell_empower.svg?raw";
import spellLightning from "../assets/icons/spell_lightning.svg?raw";
import spellInvisibility from "../assets/icons/spell_invisibility.svg?raw";
import spellHeal from "../assets/icons/spell_heal.svg?raw";
import spellCurse from "../assets/icons/spell_curse.svg?raw";
import spellSleep from "../assets/icons/spell_sleep.svg?raw";
import spellTeleport from "../assets/icons/spell_teleport.svg?raw";
import spellTime from "../assets/icons/spell_time.svg?raw";
import spellMeteor from "../assets/icons/spell_meteor.svg?raw";
import spellCharm from "../assets/icons/spell_charm.svg?raw";
import spellFog from "../assets/icons/spell_fog.svg?raw";

export type IconName =
  | "roll"
  | "card"
  | "trade"
  | "build"
  | "fort"
  | "hero"
  | "backpack"
  | "end"
  | "settings"
  | "sound"
  | "mute"
  | "help"
  | "camera"
  | "tour"
  | "chevDown"
  | "chevUp"
  | "chevLeft"
  | "chevRight"
  | "chronicle"
  | "chat"
  | "coin"
  | "book"
  | "clock"
  | "plus"
  | "minus"
  | "close"
  | "star"
  | "players"
  | "speed"
  | "jail"
  | "ultimate"
  | "buy"
  | "defend"
  | "attack"
  | "recruit"
  | "scout"
  | "mortgage"
  | "sell"
  | "ring"
  | "formation"
  | "spell_eagle"
  | "spell_earthquake"
  | "spell_palantir"
  | "spell_balrog"
  | "spell_ward"
  | "spell_dragon"
  | "spell_empower"
  | "spell_lightning"
  | "spell_invisible"
  | "spell_heal"
  | "spell_curse"
  | "spell_sleep"
  | "spell_teleport"
  | "spell_time"
  | "spell_meteor"
  | "spell_charm"
  | "spell_fog";

/** RPG set (raw SVG, recoloured to currentColor at copy time). */
const RPG_FILES: Partial<Record<IconName, string>> = {
  roll: rollDice,
  card: cardChance,
  trade: tradeSvg,
  build: buildHouse,
  fort: buildCastle,
  hero: castSpell,
  end: endTurn,
  settings: settingsSvg,
  mute: soundMute,
  help: helpSvg,
  camera: cameraSvg,
  tour: spellPalantir, // the seeing stone: a view over the far lands
  chevDown: expandSvg,
  chevUp: collapseSvg,
  chronicle: logSvg,
  book: spellbookSvg,
  coin: payGold,
  players: playersPanel,
  speed: speedSvg,
  jail: jailSvg,
  ultimate: heroUltimate,
  buy: buyProperty,
  defend: defendRent,
  attack: attackSvg,
  recruit: recruitSvg,
  scout: scoutSvg,
  mortgage: mortgageSvg,
  sell: sellSvg,
  ring: ringSvg,
  formation: formationSvg,
  spell_eagle: spellEagle,
  spell_earthquake: spellEarthquake,
  spell_palantir: spellPalantir,
  spell_balrog: spellBalrog,
  spell_ward: spellWard,
  spell_dragon: spellDragonFire,
  spell_empower: spellEmpower,
  spell_lightning: spellLightning,
  spell_invisible: spellInvisibility,
  spell_heal: spellHeal,
  spell_curse: spellCurse,
  spell_sleep: spellSleep,
  spell_teleport: spellTeleport,
  spell_time: spellTime,
  spell_meteor: spellMeteor,
  spell_charm: spellCharm,
  spell_fog: spellFog,
};

/** Spell iconKey (game/spells.ts SPELL_META) -> icon. Unknown keys fall back to the magic shield. */
const SPELL_ICON: Record<string, IconName> = {
  ward: "spell_ward",
  empower: "spell_empower",
  hex: "spell_curse",
  fog: "spell_fog",
  shield: "defend",
  invisible: "spell_invisible",
  heal: "spell_heal",
  eagle: "spell_eagle",
  charm: "spell_charm",
  sleep: "spell_sleep",
  portal: "spell_teleport",
  lightning: "spell_lightning",
  quake: "spell_earthquake",
  dragon: "spell_dragon",
  balrog: "spell_balrog",
  eye: "spell_palantir",
  hourglass: "spell_time",
  meteor: "spell_meteor",
};

export function spellIcon(iconKey: string): IconName {
  return SPELL_ICON[iconKey] ?? "defend";
}

/** Drawn fallbacks (used only where no RPG file is mapped). */
const ICON_PATHS: Partial<Record<IconName, ReactElement>> = {
  roll: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="3.5" />
      <circle cx="8" cy="8" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="16" cy="16" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="16" cy="8" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="8" cy="16" r="1.4" fill="currentColor" stroke="none" />
    </>
  ),
  card: (
    <>
      <rect x="5" y="3" width="11" height="15" rx="2" />
      <rect x="8" y="6" width="11" height="15" rx="2" fill="none" />
    </>
  ),
  trade: (
    <>
      <path d="M4 8h13l-3.5-3.5" />
      <path d="M20 16H7l3.5 3.5" />
    </>
  ),
  build: (
    <>
      <path d="M14.5 4.5l5 5-2.8 2.8-5-5z" />
      <path d="M11.7 7.3l-7.2 7.2 2.8 2.8 7.2-7.2" />
      <path d="M3 21h6" />
    </>
  ),
  fort: <path d="M5 21V10h2.5V7H10v3h4V7h2.5v3H19v11z M10 21v-4h4v4" />,
  hero: (
    <>
      <path d="M12 3l5.5 13.5H6.5z" />
      <path d="M4 18.5h16" />
    </>
  ),
  backpack: (
    <>
      <rect x="5.5" y="8" width="13" height="13" rx="3.5" />
      <path d="M9 8V6.2a3 3 0 0 1 6 0V8" />
      <path d="M9 13.5h6" />
    </>
  ),
  end: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M8 12.5l2.7 2.7L16 9.5" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" />
    </>
  ),
  sound: (
    <>
      <path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z" />
      <path d="M15.5 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11" />
    </>
  ),
  mute: (
    <>
      <path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z" />
      <path d="M16 9.5l5 5M21 9.5l-5 5" />
    </>
  ),
  help: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9.5a2.6 2.6 0 1 1 3.6 2.4c-.7.3-1.1.9-1.1 1.7" />
      <circle cx="12" cy="17" r="0.9" fill="currentColor" stroke="none" />
    </>
  ),
  camera: (
    <>
      <rect x="3" y="7" width="18" height="13" rx="2.5" />
      <circle cx="12" cy="13.5" r="3.6" />
      <path d="M8.5 7l1.5-2.8h4L15.5 7" />
    </>
  ),
  chevDown: <path d="M6 9.5l6 6 6-6" />,
  chevUp: <path d="M6 14.5l6-6 6 6" />,
  chevLeft: <path d="M14.5 6l-6 6 6 6" />,
  chevRight: <path d="M9.5 6l6 6-6 6" />,
  chronicle: (
    <>
      <path d="M6 3.5h11.5v14H6z" />
      <path d="M6 17.5a2 2 0 0 0 2 2h10.5" />
      <path d="M9.5 8h5M9.5 11.5h5" />
    </>
  ),
  coin: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="4.5" />
    </>
  ),
  book: (
    <>
      <path d="M3.5 5h6a2.5 2.5 0 0 1 2.5 2.5V20a2 2 0 0 0-2-2h-6.5z" />
      <path d="M20.5 5h-6A2.5 2.5 0 0 0 12 7.5V20a2 2 0 0 1 2-2h6.5z" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  // --- chat --- speech bubble with a tail
  chat: <path d="M4 5.5h16v10.5H10l-4.5 3.5v-3.5H4z" />,
  star: <path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.8z" />,
  players: <path d="M4 20V6l8-3 8 3v14M9 20v-6h6v6M4 10h16" />,
  speed: <path d="M4 17l6-5-6-5M12 17l6-5-6-5" />,
  jail: <path d="M6 3v18M10 3v18M14 3v18M18 3v18M4 8h16M4 16h16" />,
  ultimate: <path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.8z" />,
  buy: <path d="M4 11l8-6 8 6v9H4z M10 20v-5h4v5" />,
  defend: <path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z" />,
  attack: <path d="M5 19L19 5M19 19L5 5M4 4l3 1-2 2M20 4l-1 3-2-2M4 20l1-3 2 2M20 20l-3-1 2-2" />,
  recruit: <path d="M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20c0-3 3-5 6-5s6 2 6 5M16 11a2.5 2.5 0 1 0 0-5M18 20c0-2-1-4-3-4.5" />,
  scout: <path d="M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 9v3l2 2" />,
  mortgage: <path d="M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5z" />,
  sell: <path d="M4 6h10l6 6-6 6H4z M9 12h.01" />,
  ring: <circle cx="12" cy="13" r="6" />,
  formation: <path d="M12 3l2 4 4 .6-3 3 .7 4.2L12 13l-3.7 2 .7-4.2-3-3 4-.6z" />,
  spell_eagle: <path d="M3 12c4-6 8-4 9 0 1-4 5-6 9 0-3 1-5 2-9 6-4-4-6-5-9-6z" />,
  spell_earthquake: <path d="M3 18h4l2-4 3 4 3-6 3 6h5" />,
  spell_palantir: <circle cx="12" cy="12" r="8" />,
  spell_balrog: <path d="M6 18c0-6 2-9 6-13 4 4 6 7 6 13H6z" />,
  spell_ward: <path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z" />,
  spell_dragon: <path d="M3 14c4-1 6-5 9-7 2 3 5 4 9 3-2 4-4 6-9 6-3 0-6 0-9-2z" />,
  spell_empower: <path d="M12 20V4M6 10l6-6 6 6" />,
  spell_lightning: <path d="M13 3L5 14h6l-1 7 8-11h-6z" />,
  spell_invisible: <path d="M3 12s3-6 9-6 9 6 9 6-3 6-9 6-9-6-9-6zM4 4l16 16" />,
  spell_heal: <path d="M10 4h4v6h6v4h-6v6h-4v-6H4v-4h6z" />,
  spell_curse: <path d="M12 3c-4 0-6 3-6 6v3l-2 3h16l-2-3V9c0-3-2-6-6-6zM9 14h.01M15 14h.01" />,
  spell_sleep: <path d="M4 5h6L4 11h6M14 11h6l-6 6h6" />,
  spell_teleport: <path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8 12h8M12 8v8" />,
  spell_time: <path d="M7 3h10M7 21h10M8 3c0 5 8 5 8 9s-8 4-8 9M16 3c0 5-8 5-8 9s8 4 8 9" />,
  spell_meteor: <path d="M14 4l6 6-8 8-6-6zM5 19l-2 2" />,
  spell_charm: <path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10z" />,
  spell_fog: <path d="M4 9h16M6 13h14M3 17h12" />,
};

export function Icon({ name, size = 20, className }: { name: IconName; size?: number; className?: string }) {
  const cls = "ui-icon" + (className ? " " + className : "");
  const raw = RPG_FILES[name];
  if (raw) {
    return (
      <span
        className={cls + " ui-icon-rpg"}
        style={{ width: size, height: size }}
        aria-hidden="true"
        dangerouslySetInnerHTML={{ __html: raw }}
      />
    );
  }
  const shape = ICON_PATHS[name] ?? ICON_PATHS.star;
  return (
    <svg
      className={cls}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {shape}
    </svg>
  );
}
