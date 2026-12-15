// Hằng số dùng chung cho menu chính. Đổi REPO_URL ở một chỗ duy nhất khi có đường dẫn repo thật.
import { joinHash } from "../../net/lobbyStore";

export const REPO_URL = "https://github.com/";
export const APP_VERSION = "0.1.0";
export const APP_BUILD_LABEL = "Bản thử nghiệm";

/** Đọc phần mã thô từ "#join=CODE" (link mời). Trả null nếu hash không có tham số join. */
export function readJoinCodeFromHash(): string | null {
  const m = /[#&]join=([^&]*)/i.exec(window.location.hash);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return m[1];
  }
}

/** Link mời: cùng trang, hash #join=CODE (không tạo 404 trên GitHub Pages). */
export function inviteLink(code: string): string {
  return `${window.location.origin}${window.location.pathname}${joinHash(code)}`;
}
