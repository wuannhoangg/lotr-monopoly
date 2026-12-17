import { create } from "zustand";

/** The only emotes that may travel over the wire. Labels live here, not in UI files. */
export const EMOTES = [
  { id: "praise", glyph: "👏", label: "Khen" },
  { id: "laugh", glyph: "😂", label: "Cười" },
  { id: "angry", glyph: "😡", label: "Giận" },
  { id: "cry", glyph: "😭", label: "Khóc" },
  { id: "celebrate", glyph: "🎉", label: "Ăn mừng" },
  { id: "handshake", glyph: "🤝", label: "Bắt tay" },
  { id: "rich", glyph: "💰", label: "Giàu rồi" },
  { id: "hot", glyph: "🔥", label: "Nóng" },
  { id: "cool", glyph: "😎", label: "Ngầu" },
  { id: "think", glyph: "🤔", label: "Suy nghĩ" },
  { id: "gg", glyph: "🏆", label: "GG" },
  { id: "hurry", glyph: "⏩", label: "Nhanh lên" },
] as const;

export type EmoteId = (typeof EMOTES)[number]["id"];
const EMOTE_IDS: ReadonlySet<string> = new Set(EMOTES.map((emote) => emote.id));

export function isEmoteId(x: unknown): x is string {
  return typeof x === "string" && EMOTE_IDS.has(x);
}

export const EMOTE_COOLDOWN_MS = 1500;
export const EMOTE_SHOW_MS = 2500;

export function canEmitEmote(lastAt: number | undefined, now: number): boolean {
  return lastAt === undefined || now - lastAt >= EMOTE_COOLDOWN_MS;
}

export interface ActiveEmote {
  seat: number;
  id: EmoteId;
  at: number;
  key: string;
}

export function visibleEmotes(items: readonly ActiveEmote[], now: number): ActiveEmote[] {
  return items.filter((item) => now - item.at < EMOTE_SHOW_MS);
}

export const EMOTE_TEXT = {
  button: "Biểu cảm",
  choose: "Chọn biểu cảm",
  unavailable: "Chưa có ghế để gửi biểu cảm",
} as const;

interface EmoteState {
  active: ActiveEmote[];
  show: (seat: number, id: string, at?: number) => boolean;
  prune: (now?: number) => void;
  clear: () => void;
}

let nextKey = 0;

export const useEmotes = create<EmoteState>((set) => ({
  active: [],
  show: (seat, id, at = Date.now()) => {
    if (!Number.isInteger(seat) || seat < 0 || seat > 3 || !isEmoteId(id)) return false;
    const entry: ActiveEmote = { seat, id: id as EmoteId, at, key: `${seat}-${at}-${nextKey++}` };
    set((state) => ({ active: [...visibleEmotes(state.active, at), entry] }));
    const timer = globalThis.setTimeout(() => useEmotes.getState().prune(Date.now()), Math.max(0, at + EMOTE_SHOW_MS - Date.now()));
    const maybeUnref = timer as ReturnType<typeof setTimeout> & { unref?: () => void };
    maybeUnref.unref?.();
    return true;
  },
  prune: (now = Date.now()) => set((state) => ({ active: visibleEmotes(state.active, now) })),
  clear: () => set({ active: [] }),
}));

export function showEmote(seat: number, id: string, at?: number): boolean {
  return useEmotes.getState().show(seat, id, at);
}

type EmoteSender = (id: string) => boolean;
let sender: { owner: object; seat: number; send: EmoteSender } | null = null;

export function registerEmoteSender(owner: object, seat: number, send: EmoteSender): void {
  sender = { owner, seat, send };
}

export function unregisterEmoteSender(owner: object): void {
  if (sender?.owner === owner) {
    sender = null;
    useEmotes.getState().clear();
  }
}

/** Network sessions register a sender; outside a room the emote is local-only. */
export function sendEmote(id: string, seat: number | null): boolean {
  if (!isEmoteId(id) || !Number.isInteger(seat) || seat === null || seat < 0 || seat > 3) return false;
  if (sender && sender.seat === seat) return sender.send(id);
  return showEmote(seat, id);
}
