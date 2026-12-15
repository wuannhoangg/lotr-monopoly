// Trạng thái "đã xem hướng dẫn" (localStorage). Tách khỏi Tutorial.tsx để file component chỉ export component.
export const TUTORIAL_KEY = "middle-earth-monopoly:tutorial-v1";

/** Đã xem hướng dẫn chưa; trả false nếu localStorage không dùng được */
export function isTutorialDone(): boolean {
  try {
    return window.localStorage.getItem(TUTORIAL_KEY) === "1";
  } catch {
    return false;
  }
}

/** Ghi nhận đã xem hướng dẫn; bỏ qua lỗi khi localStorage bị chặn */
export function markTutorialDone(): void {
  try {
    window.localStorage.setItem(TUTORIAL_KEY, "1");
  } catch {
    /* không có bộ nhớ: lần sau sẽ hiện lại, chấp nhận được */
  }
}
