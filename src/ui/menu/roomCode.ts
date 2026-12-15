// Ký tự của ô nhập mã (cùng bảng với ROOM_ALPHABET trong src/net/code.ts). Phần chuẩn hóa dùng lại từ lobbyStore.
export const ROOM_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const ROOM_CODE_LENGTH = 5;

export function isRoomChar(c: string): boolean {
  return c.length === 1 && ROOM_ALPHABET.includes(c);
}

export { forbiddenRoomCodeChars, formatRoomCode, isValidRoomCode, normalizeRoomCode } from "../../net/lobbyStore";
