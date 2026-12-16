// Room codes: 5 characters from a 31-character alphabet (no 0, O, 1, I, L). See DESIGN-MULTIPLAYER.md section 4.
export const ROOM_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const ROOM_CODE_LENGTH = 5;

/** Generates a random room code. `rng` is injectable for tests. */
export function generateRoomCode(rng: () => number = Math.random): string {
  let out = "";
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
    out += ROOM_ALPHABET[Math.floor(rng() * ROOM_ALPHABET.length)];
  }
  return out;
}

/**
 * Cleans user input: uppercases and removes spaces and dashes (so "k7q-x2" becomes "K7QX2").
 * Other characters are kept, so isValidRoomCode can report them. Do not use this as a validator.
 */
export function normalizeRoomCode(input: string): string {
  return input.toUpperCase().replace(/[\s-]/g, "");
}

/** True when the input is exactly 5 characters, all from ROOM_ALPHABET. Expects normalized input. */
export function isValidRoomCode(code: string): boolean {
  if (code.length !== ROOM_CODE_LENGTH) return false;
  for (const ch of code) {
    if (!ROOM_ALPHABET.includes(ch)) return false;
  }
  return true;
}

/** Characters in the input that can never appear in a code (for an inline hint such as "Mã không có ký tự này"). */
export function forbiddenRoomCodeChars(input: string): string[] {
  const seen = new Set<string>();
  for (const ch of normalizeRoomCode(input)) {
    if (!ROOM_ALPHABET.includes(ch)) seen.add(ch);
  }
  return [...seen];
}

/** Display form: "K7Q-X2" style (3 + 2). */
export function formatRoomCode(code: string): string {
  return code.length > 3 ? `${code.slice(0, 3)}-${code.slice(3)}` : code;
}

/** Hash used by invite links: "#join=K7QX2". Works on GitHub Pages (no router). Kept for old links/tests. */
export function joinHash(code: string): string {
  return `#join=${code}`;
}

/** Reads a room code from a location hash such as "#join=K7QX2"; returns null when absent or invalid. */
export function parseJoinHash(hash: string): string | null {
  const m = /^#join=([^&]+)/.exec(hash);
  if (!m) return null;
  const code = normalizeRoomCode(decodeURIComponent(m[1]));
  return isValidRoomCode(code) ? code : null;
}

/**
 * Query used by invite links: "?join=K7QX2". A query parameter survives the Messenger/Facebook in-app browser
 * handoff to Safari (the hash is often dropped) and works on GitHub Pages without a 404.
 */
export function joinQuery(code: string): string {
  return `?join=${code}`;
}

/** Reads a room code from a query string such as "?join=K7QX2"; returns null when absent or invalid. */
export function parseJoinSearch(search: string): string | null {
  const raw = new URLSearchParams(search).get("join");
  if (raw === null) return null;
  const code = normalizeRoomCode(raw);
  return isValidRoomCode(code) ? code : null;
}
