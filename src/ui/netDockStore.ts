// Bảng nổi của ván mạng ở góc dưới trái: một bảng với hai thẻ "Trò chuyện" và "Voice", thu gọn thành hai nút tròn.
// Đang mở hay đóng và thẻ nào đang chọn được nhớ trong localStorage ("mm.netDock"); đọc và ghi đều trong try/catch.
// Lần đầu (chưa có gì được nhớ): trên máy tính bảng mở sẵn ở thẻ Voice để người chơi thấy; điện thoại bắt đầu thu gọn.
import { create } from "zustand";

export type DockTab = "chat" | "voice";

const KEY = "mm.netDock";

interface Saved {
  open: boolean;
  tab: DockTab;
}

function isPhone(): boolean {
  try {
    return globalThis.matchMedia?.("(max-width: 680px)").matches ?? false;
  } catch {
    return false;
  }
}

function load(): Saved | null {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as Partial<Saved>;
    if (typeof d.open !== "boolean" || (d.tab !== "chat" && d.tab !== "voice")) return null;
    return { open: d.open, tab: d.tab };
  } catch {
    return null;
  }
}

function save(s: Saved): void {
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(s));
  } catch {
    // storage blocked: the choice lasts until the page closes
  }
}

const start: Saved = load() ?? { open: !isPhone(), tab: "voice" };

interface NetDockState extends Saved {
  setOpen: (open: boolean) => void;
  setTab: (tab: DockTab) => void;
  /** Opens the panel on a tab (the round buttons use this) */
  show: (tab: DockTab) => void;
}

export const useNetDock = create<NetDockState>((set, get) => ({
  ...start,
  setOpen: (open) => {
    set({ open });
    save({ open, tab: get().tab });
  },
  setTab: (tab) => {
    set({ tab });
    save({ open: get().open, tab });
  },
  show: (tab) => {
    set({ open: true, tab });
    save({ open: true, tab });
  },
}));
