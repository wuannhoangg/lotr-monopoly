// Toàn bộ chuỗi giao diện tiếng Việt (giọng Trung Địa). Sửa chữ nghĩa tại đây, không sửa trong component.
import type { BuffKind, WorldEventId } from "../game/types";

/** Biểu tượng cho từng hiệu ứng (nhãn, mô tả lấy từ BUFF_META trong game/buffs.ts) */
export const BUFF_ICON: Record<BuffKind, string> = {
  courage: "⚜️",
  shadow: "👁️",
  fog: "🌫️",
  feast: "🍖",
  plague: "🦠",
  sanctuary: "🕊️",
  haste: "🐎",
  cursedGold: "🪙",
  invisible: "🫥",
  shield: "🛡️",
};

/** Biểu tượng cho từng sự kiện thế giới (nhãn, mô tả lấy từ WORLD_EVENT_META trong game/worldEvents.ts) */
export const WORLD_ICON: Record<WorldEventId, string> = {
  winter: "❄️",
  harvest: "🌾",
  war: "⚔️",
  darkness: "🌑",
  moonlight: "🌙",
  festival: "🎪",
  shield: "🛡️",
  eruption: "🌋",
};

/** Đơn vị tiền tệ: "đồng vàng", ký hiệu ◈ */
export const CURRENCY_NAME = "đồng vàng";
export const CURRENCY_SYMBOL = "◈";

/** Định dạng số tiền: 1500 -> "◈1500" */
export const money = (n: number): string => `${CURRENCY_SYMBOL}${n}`;

/** Năm chủng tộc chơi được (index khớp với `pieces` trong store). Thông tin chỉ dùng cho UI. */
export const PIECE_INFO = [
  {
    name: "Hobbit",
    icon: "🦶",
    flavour: "Bé nhỏ nhưng gan dạ. Ẩn mình nơi ngõ hẻm, lặng lẽ gom góp từng đồng vàng.",
  },
  {
    name: "Elf",
    icon: "🧝",
    flavour: "Trường thọ và thanh nhã. Giữ lời hứa cổ xưa như giữ một mạch vàng.",
  },
  {
    name: "Người Lùn",
    icon: "⛏️",
    flavour: "Thợ rèn của núi sâu. Đào bới không biết mệt, không nhường một tấc đá.",
  },
  {
    name: "Phù Thủy",
    icon: "🧙",
    flavour: "Pháp sư lang thang với cây gậy phát sáng. Tri thức chính là binh khí.",
  },
  {
    name: "Orc",
    icon: "👹",
    flavour: "Lũ tối tăm dưới bóng Sauron. Đoạt lấy bằng mọi giá, chẳng hỏi ai.",
  },
] as const;

/** Tên gọi hai loại thẻ bài (chỉ dùng trong UI) */
export const DECK_INFO = {
  chance: { title: "Quả cầu Palantír", symbol: "◉" },
  community: { title: "Cuộn thư Gandalf", symbol: "✶" },
} as const;

export const S = {
  common: {
    close: "Đóng",
    done: "Hoàn tất",
    cancel: "Hủy",
  },

  app: {
    title: "Trung Địa Tỷ Phú",
    subtitle: "Cuộc chiến giành lãnh địa",
  },

  setup: {
    tagline: "Một hành trình giành đất, dựng thành và gieo nỗi sợ khắp Trung Địa.",
    zonesHeading: "Các vùng đất",
    playerCount: "Số người chơi",
    namePlaceholder: "Tên người chơi",
    human: "Người",
    ai: "AI",
    pickRaceFor: (name: string) => `Chọn chủng tộc cho ${name}`,
    defaultHumanName: "Lữ khách",
    // Tên AI theo màu quân (ghế 1..5: xanh dương, vàng, tím, lục lam, hồng)
    defaultAiName: (n: number) =>
      ["AI·Tiểu Lam", "AI·Tiểu Hoàng", "AI·Tiểu Tím", "AI·Tiểu Thanh", "AI·Tiểu Hồng"][n - 1] ?? `AI·Tiểu ${n}`,
    start: "Khởi hành",
    racesHeading: "Chủng tộc",
    changeRace: "Đổi chủng tộc",
    aiPersonality: "Tính cách AI",
    personalityAuto: "Tự động",
    aiDifficulty: "Độ khó AI",
    passive: "Thiên phú",
  },

  hud: {
    gameTitle: "Trung Địa Tỷ Phú",
    round: (n: number) => `Vòng ${n}`,
    turnOf: "Lượt của",
    yourTurn: "Đến lượt bạn!",
    aiThinking: "(AI đang suy tính…)",
    doubles: "Song hợp!",
    endTurn: "Kết thúc lượt",
    rollDice: "Gieo xúc xắc",
    card: "Thẻ bài",
    trade: "Giao dịch",
    build: "Xây dựng",
    backpack: "Hành trang",
    gameOverTitle: "Cuộc chiến đã kết thúc",
    mute: "Tắt âm thanh",
    unmute: "Bật âm thanh",
    ring: "Nhẫn",
    ringBearer: (name: string) => `${name} đang mang Chiếc Nhẫn Duy Nhất`,
    ringTag: "Chiếc Nhẫn Duy Nhất",
    jailHeader: "Bạn đang bị giam trong hầm ngục:",
    jailRoll: "Gieo đôi để thoát",
    jailPay: (fine: number) => `Nộp phạt ${money(fine)}`,
    jailCard: "Dùng thẻ thoát ngục",
    debt: (amount: number) => `Bạn đang nợ ${money(amount)}`,
    debtCreditor: (name: string) => `(chủ nợ: ${name})`,
    debtHint:
      'Không đủ vàng! Hãy bấm "Xây dựng" để phá dỡ tháp canh hoặc cầm cố lãnh địa. Đủ vàng sẽ tự động trả nợ.',
    aiMark: "AI",
    netWorth: "Tài sản ròng",
    jailCards: (n: number) => `Thẻ thoát ngục ×${n}`,
    help: "Luật chơi (?)",
    passiveTitle: "Thiên phú chủng tộc",
    buffsTitle: "Hiệu ứng đang có",
    roundsLeft: (n: number) => `${n} vòng`,
  },

  viewer: {
    you: "Bạn",
    spectator: "Bạn đang xem ván chơi này, không có lượt hay quyền quyết định.",
    waitBuy: (who: string, tile: string) => `Đang chờ ${who} quyết định mua ${tile}…`,
    waitAuction: (tile: string, bid: string, who: string) => `Đấu giá ${tile}: giá ${bid}. Đang chờ ${who} trả giá…`,
    waitTrade: (who: string) => `Đang chờ ${who} trả lời đề nghị giao dịch…`,
    waitSiege: (who: string, tile: string) => `${who} đang cân nhắc vây hãm ${tile}…`,
    waitRingDuel: (who: string) => `${who} đang quyết đấu vì Chiếc Nhẫn…`,
    waitDebt: (who: string) => `${who} đang xử lý khoản nợ…`,
    noBid: "chưa có",
    cardOf: (who: string) => `Thẻ của ${who}`,
    battleLine: (att: string, def: string, tile: string, captured: boolean) =>
      `⚔️ ${att} đánh ${def} tại ${tile}: ${captured ? "chiếm được" : "giữ vững"}`,
  },

  log: {
    title: "Biên niên sử",
    resizeW: "Đổi chiều rộng biên niên sử",
    resizeH: "Đổi chiều cao biên niên sử",
    resizeWH: "Đổi kích thước biên niên sử",
    resizeHint: "Kéo để đổi kích thước. Nhấp đúp để về mặc định.",
  },

  world: {
    banner: "Sự kiện thế giới",
    roundsLeft: (n: number) => `còn ${n} vòng`,
  },

  rules: {
    title: "Luật chơi",
    close: "Đóng",
    buffsHeading: "Hiệu ứng (Buff & Curse)",
    buffsNote: "Hiệu ứng có thời hạn theo lượt của bạn. Xanh là ân huệ, đỏ là lời nguyền.",
    worldHeading: "Sự kiện thế giới",
    worldNote: "Áp dụng cho cả bàn trong vài vòng. Người dẫn chuyện có thể kích hoạt khi bàn quá yên.",
    raceHeading: "Thiên phú chủng tộc",
    raceNote: "Luôn có hiệu lực với chủng tộc của bạn.",
    warHeading: "Khắc chế chiến tranh",
    warNote: "Hệ số nhân sức công của đòn đánh theo thế trận (hàng: đòn đánh, cột: thế trận).",
    unitsNone: "không khắc chế riêng",
    unitsSiege: "bỏ qua một nửa pháo đài của thủ quân; yếu với mọi lớp còn lại",
    protectHeading: "Bảo hộ lãnh địa",
    protectText:
      "Khi mua hoặc chiếm một lãnh địa, gieo d6: được bảo hộ ⌈d6 ÷ 2⌉ vòng (1 đến 3). Trong thời gian này không ai có thể xâm lược ô đó; người ghé thăm vẫn phải trả thuê bình thường. Mỗi vòng trôi qua giảm 1.",
    wardHint: "Phép Kết Giới cũng có thể bảo hộ thêm 2 vòng.",
  },

  card: {
    drawnTitle: "Thẻ bài",
    empty: "Chưa rút thẻ trong lượt này. Hãy đi đến ô Palantír hoặc Cuộn thư để rút thẻ.",
  },

  buy: {
    title: "Mua lãnh địa",
    price: "Giá",
    yourGold: "Vàng của bạn",
    buy: "Mua",
    decline: "Từ chối (mở đấu giá)",
  },

  auction: {
    title: (name: string) => `Đấu giá: ${name}`,
    currentBid: "Giá hiện tại",
    none: "Chưa có",
    turnToBid: "Đến lượt trả giá của",
    waiting: "…",
    bid: (n: number) => `Trả ${money(n)}`,
    pass: "Bỏ cuộc",
  },

  manage: {
    title: (name: string, cash: number) => `Xây dựng & cầm cố: ${name} (${money(cash)})`,
    none: "Bạn chưa sở hữu lãnh địa nào.",
    mortgaged: "(đang cầm cố)",
    fortress: "Thành trì",
    towers: (n: number) => `${n} tháp canh`,
    upgradeFortress: "Nâng thành trì",
    upgrade: "Xây thêm",
    sell: "Phá dỡ",
    mortgage: "Cầm cố",
    redeem: "Chuộc lại",
  },

  trade: {
    title: "Đàm phán giao dịch",
    partner: "Đối tác",
    youGive: "Bạn trao",
    theyGive: (name: string) => `${name} trao`,
    gold: "Vàng",
    notTradable: "(có công trình hoặc đang cầm cố, không thể giao dịch)",
    propose: "Đề nghị giao dịch",
    cancel: "Hủy",
  },

  tradeResponse: {
    title: "Đề nghị giao dịch",
    proposes: "đề nghị trao đổi:",
    theyGive: "Họ trao",
    youGive: "Bạn trao",
    none: "Không có",
    accept: "Chấp nhận",
    reject: "Từ chối",
  },

  gameOver: {
    victory: (name: string) => `${name} chiến thắng!`,
    banner: "Chiến thắng vang dội",
    turns: (n: number) => `Trải qua ${n} vòng`,
    ranking: "Bảng xếp hạng",
    bankrupt: "(phá sản)",
    returnToMenu: "Về menu",
  },

  backpack: {
    title: (name: string) => `Hành trang: ${name}`,
    gold: "Vàng",
    netWorth: "Tài sản ròng",
    jailCards: (n: number) => `Thẻ thoát ngục × ${n}`,
    owned: (n: number) => `Lãnh địa sở hữu: ${n}`,
    none: "(chưa có)",
  },

  property: {
    emptyLand: (doubled: string) => `Đất trống (cả vùng ×2: ${doubled})`,
    level: (n: number) => `Tháp canh cấp ${n}`,
    fortress: "Thành trì",
    upgradeCost: "Chi phí xây thêm / cấp",
    mortgageValue: (v: string) => `Giá cầm cố ${v}`,
    owner: (name: string) => `Chủ sở hữu: ${name}`,
    currentRent: (v: string) => `Thuế hiện tại ${v}`,
    railroad: "Thuế theo số bến cảng: 1 bến ◈25 · 2 bến ◈50 · 3 bến ◈100 · 4 bến ◈200",
    utility: "Thuế = điểm xúc xắc ×4; sở hữu cả hai lò rèn thì ×10",
    deedTitle: "Văn tự lãnh địa",
    protection: (n: number) => `🛡 Bảo hộ ${n} vòng`,
    garrisonCount: (n: number) => `Đồn trú: ${n} binh`,
  },

  // ---- Chiến tranh: vây hãm, thành trì, anh hùng, Nhẫn, báo cáo trận đánh
  war: {
    hud: {
      fortress: "Thành trì",
      hero: "Anh hùng",
      level: (n: number) => `Cấp ${n}`,
      pp: "PP",
      army: "Quân",
      eyeSkip: "Mắt Sauron: bỏ lượt",
      fortOpen: "Thành trì (F)",
      heroOpen: "Anh hùng (H)",
      dockClose: "Đóng bảng",
      dockCollapse: "Thu gọn",
      dockExpand: "Mở rộng",
      needOwnTile: "Đứng trên lãnh địa của bạn để mở",
      questBanner: (n: number, name: string) => `Orodruin: còn ${n} vòng — ${name}`,
      nazgulBanner: (tile: string) => `Nazgûl ở: ${tile}`,
      destroyRing: "Hủy Nhẫn tại Orodruin",
      destroyRingBusy: (n: number) => `Đang hủy Nhẫn: còn ${n} vòng`,
      keysHint: "F thành trì · H anh hùng · Esc đóng bảng",
    },

    tactic: {
      charge: "Xung phong",
      flank: "Bao vây",
      barrage: "Pháo kích",
    },

    siege: {
      title: "Vây hãm thành trì",
      intro: (tile: string) => `Bạn đứng trước ${tile}. Chọn: trả thuế, do thám, hoặc tấn công.`,
      owner: (name: string) => `Chủ: ${name}`,
      fortLevel: (lv: number) => (lv === 0 ? "Chưa có pháo đài" : lv >= 5 ? "Thành trì (cấp 5)" : `Pháo đài cấp ${lv}`),
      garrison: "Đồn trú",
      garrisonTotal: (n: number) => `Tổng ${n} binh`,
      garrisonEmpty: "Không có đồn trú: không còn gì cản bước",
      stanceUnknown: "Đội hình: ??? (chưa do thám)",
      stanceKnown: (label: string) => `Đội hình: ${label}`,
      protectedFor: (n: number) => `Được bảo hộ ${n} vòng`,
      unprotected: "Không được bảo hộ",
      army: "Đạo quân của bạn",
      armyTotal: (n: number) => `Tổng ${n} binh`,
      forecast: "Dự báo trận đánh",
      forecastNote: "Ước lượng theo sức mạnh kỳ vọng. Vận may mỗi vòng (xúc xắc d6) có thể đảo kết quả.",
      attackPower: "Công",
      defensePower: "Thủ",
      ratio: (r: string) => `Tỉ số công/thủ ${r}`,
      ratioRange: (lo: string, hi: string) => `Tỉ số công/thủ ${lo}–${hi}`,
      band: {
        up: "Thế thượng phong",
        even: "Cân bằng",
        down: "Bất lợi",
        unclear: "Tùy đội hình",
      },
      beats: (list: string) => `Mạnh với: ${list}`,
      losesTo: (list: string) => `Yếu với: ${list}`,
      wheelTitle: "Bảng khắc chế",
      wheelNote: "Hàng: đòn tấn công · Cột: thế trận · Số: hệ số sức công. Ô sáng là đòn khắc chế.",
      wheelUnknown: "Thế trận chưa rõ: chưa đánh dấu ô khắc chế nào.",
      counterHint: (tac: string, stance: string) => `Đòn khắc chế ${stance}: ${tac}.`,
      attack: "Tấn công",
      scout: (cost: number) => `Do thám (${money(cost)})`,
      scoutFree: "Do thám (miễn phí)",
      scouted: "Đã do thám",
      payRent: (amount: number) => `Trả thuê ${money(amount)}`,
      noArmy: "Đạo quân trống: không thể tấn công",
      noForce: "Không có quân",
      notYourTurn: "Chỉ quyết định trong lượt của bạn",
    },

    fort: {
      title: "Thành trì",
      notOwn: "Đứng trên lãnh địa của bạn để chỉnh sửa.",
      notAction: "Chỉnh sửa trong giai đoạn hành động của lượt bạn.",
      level: (lv: number) => (lv === 0 ? "Đất trống" : lv >= 5 ? "Thành trì (cấp 5)" : `Tháp canh cấp ${lv}`),
      build: (cost: number) => `Xây thêm ${money(cost)}`,
      upgradeFortress: (cost: number) => `Nâng thành trì ${money(cost)}`,
      sell: (refund: number) => `Phá dỡ +${money(refund)}`,
      garrison: "Đồn trú",
      slots: (used: number, cap: number) => `${used}/${cap} chỗ`,
      emptyGarrison: "Chưa có binh đồn trú.",
      army: "Đạo quân ngoài chiến trường",
      emptyArmy: "Chưa có binh ngoài chiến trường.",
      stance: "Thế trận",
      stanceNote: "Đội hình khi bị tấn công. Kẻ thù chỉ biết khi đã do thám.",
      stanceBeats: "Khắc",
      stanceLosesTo: "Bị khắc bởi",
      stanceDesc: {
        shieldwall: "Khiên xếp thành tường, đứng vững trước xung phong.",
        counter: "Đánh trả ngay khi bị tạt sườn.",
        skirmish: "Lính nhẹ tản ra, né loạt tên và đánh vào sườn.",
      },
      none: "không có",
      protection: (n: number) => `Được bảo hộ ${n} vòng`,
      noProtection: "Chưa được bảo hộ: có thể bị vây hãm",
      recruit: "Chiêu mộ",
      recruitTo: "Chiêu mộ vào",
      toGarrison: "Đồn trú",
      toArmy: "Đạo quân",
      counter: (list: string) => `khắc chế: ${list}`,
      siegeUnit: "công thành: bỏ qua một nửa pháo đài",
      noCounter: "không khắc chế riêng",
      noUnits: "Vùng này chưa có đơn vị để chiêu mộ.",
      notInZone: "Ô này không thuộc vùng chiêu mộ.",
      power: "Sức",
      cost: "Giá",
      elite: "Tinh nhuệ",
    },

    hero: {
      title: "Anh hùng",
      level: (n: number) => `Cấp ${n}`,
      maxLevel: "Đã đạt cấp tối đa",
      xpToNext: (n: number) => `Còn ${n} XP để lên cấp`,
      mult: (m: string) => `Sức mạnh ×${m}`,
      pp: "PP",
      army: "Đạo quân",
      armyCount: (n: number, cap: number) => `${n}/${cap}`,
      ultimate: "Đại chiêu",
      ultimateReady: "Sẵn sàng",
      ultimateLocked: (lv: number) => `Cần cấp ${lv}`,
      ultimateSpent: "Đã dùng, chờ hồi",
      ultimateUse: "Dùng đại chiêu",
      ultimateDesc: [
        "Trộm một phần vàng mặt của đối thủ (có giới hạn).",
        "Tiêu diệt một phần đạo quân ngoài chiến trường của đối thủ.",
        "Triệu hồi Rìu thủ Người Lùn miễn phí vào đạo quân.",
        "Phép kế tiếp trong lượt này miễn phí, và được niệm thêm một phép miễn phí.",
        "Triệu hồi Orc chiến binh miễn phí vào đạo quân.",
      ] as readonly string[],
      rival: "Đối thủ",
      tile: "Ô",
      pickRival: "— chọn đối thủ —",
      pickTile: "— chọn ô —",
      spellbook: "Sách Phép (vàng)",
      spellHint: "Chọn một phép để xem mục tiêu. Mỗi lượt chỉ niệm được một phép.",
      castThisTurn: "Đã niệm phép trong lượt này.",
      cast: "Niệm phép",
      cost: (n: number) => `${n} vàng`,
      notMyTurn: "Chỉ niệm phép trong lượt của bạn.",
      noTargets: "Không có mục tiêu hợp lệ.",
      noPP: (need: number, have: number) => `Không đủ vàng (cần ${need}, có ${have}).`,
      busy: "Đang có lựa chọn chờ xử lý.",
      ultimateNeedsRival: "Cần chọn đối thủ.",
    },

    ring: {
      duelTitle: "Tranh đoạt Chiếc Nhẫn",
      duelBody: (challenger: string, bearer: string) =>
        `${challenger} gặp ${bearer} tại cùng một ô. Mỗi bên gieo d6; người thách phải thắng hẳn mới giành được Nhẫn, hòa thì Nhẫn ở lại với người đang giữ.`,
      duelLevels: (c: number, b: number) => `Cấp anh hùng: bạn ${c} · đối thủ ${b}`,
      duelRule: "Tung xúc xắc d6 đấu d6: người thách phải thắng hẳn mới giành được Nhẫn.",
      duelFight: "Đấu giành Nhẫn",
      duelSkip: "Bỏ qua",
    },

    battle: {
      title: "Báo cáo trận đánh",
      subtitle: (att: string, def: string, tile: string) => `${att} tấn công ${def} tại ${tile}`,
      tactic: (name: string) => `Đòn: ${name}`,
      stance: (name: string) => `Thế trận: ${name}`,
      round: (n: number) => `Vòng ${n}`,
      rolls: (a: number, d: number) => `Tổng 2 xúc xắc: ${a} · ${d}`,
      attLosses: "Công thất",
      defLosses: "Thủ thất",
      none: "không",
      captured: (att: string, tile: string) => `${att} chiếm được ${tile}!`,
      held: (def: string, tile: string) => `${def} giữ vững ${tile}.`,
      attSurvivors: "Công còn",
      defSurvivors: "Thủ còn",
      dismiss: "Đóng báo cáo",
    },
  },
} as const;

/** Chế độ điện thoại: xoay ngang, toàn màn hình, thêm vào màn hình chính (src/ui/PhoneMode.tsx) */
export const PHONE_S = {
  rotateTitle: "Xoay ngang điện thoại để chơi",
  rotateSub: "Trung Địa Tỷ Phú cần màn hình ngang. Xoay máy sang ngang để bàn cờ hiện đủ.",
  playPortrait: "Cứ chơi dọc",
  enterFull: "Toàn màn hình",
  exitFull: "Thoát toàn màn hình",
  iosHint: "Thêm vào Màn hình chính để chơi toàn màn hình: bấm Chia sẻ rồi chọn \"Thêm vào Màn hình chính\".",
  iosHintOk: "Đã hiểu",
};
