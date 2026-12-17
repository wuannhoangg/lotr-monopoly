// Cờ "đã xem hướng dẫn nhanh" trong localStorage. Thuần (không import css/react) để test được bằng tsx.
const KEY = "tdtp.quickstart.seen.v1";

/** Lần đầu vào game thì true. Không có localStorage (chế độ ẩn danh...) thì false để không hiện lặp mỗi lần. */
export function shouldAutoShowQuickStart(): boolean {
  try {
    return localStorage.getItem(KEY) === null;
  } catch {
    return false;
  }
}

export function markQuickStartSeen(): void {
  try {
    localStorage.setItem(KEY, "1");
  } catch {
    /* không lưu được thì thôi */
  }
}
