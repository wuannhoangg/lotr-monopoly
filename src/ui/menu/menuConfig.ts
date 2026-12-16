// Hằng số dùng chung cho menu chính. Đổi REPO_URL ở một chỗ duy nhất khi có đường dẫn repo thật.
import { joinQuery } from "../../net/code";

export const REPO_URL = "https://github.com/";
export const APP_VERSION = "0.1.0";
export const APP_BUILD_LABEL = "Bản thử nghiệm";

/**
 * Đọc mã thô từ link mời: ưu tiên ?join=CODE (sống sót qua bước chuyển Messenger -> Safari),
 * sau đó mới đến #join=CODE (link cũ). Trả null nếu URL không có tham số join.
 */
export function readJoinCodeFromHash(): string | null {
  const fromSearch = new URLSearchParams(window.location.search).get("join");
  if (fromSearch !== null) return fromSearch;
  const m = /[#&]join=([^&]*)/i.exec(window.location.hash);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return m[1];
  }
}

/** Bí danh của readJoinCodeFromHash: đọc mã mời từ cả query lẫn hash. */
export const readJoinCodeFromUrl = readJoinCodeFromHash;

/**
 * Link mời: cùng trang, query ?join=CODE (không tạo 404 trên GitHub Pages; Messenger không làm rơi
 * như phần hash khi mở sang Safari/Chrome).
 */
export function inviteLink(code: string): string {
  return `${window.location.origin}${window.location.pathname}${joinQuery(code)}`;
}

/** Trình duyệt trong ứng dụng (Messenger, Facebook, Instagram, Zalo, Line): link mời cần mở sang Safari/Chrome. */
export function isInAppBrowser(): boolean {
  return /FBAN|FBAV|FB_IAB|Messenger|Instagram|Line\/|Zalo/i.test(globalThis.navigator?.userAgent ?? "");
}
