// Phím tắt toàn cục (window keydown) không được nhận phím đang gõ trong ô nhập: ô chat, ô tên, ô tìm kiếm...
// Dùng ở mọi listener window.keydown có phím một chữ hoặc Enter/Esc.

/** True when the key was typed into a text field (input, textarea, select or an editable element). */
export function isTypingTarget(e: KeyboardEvent): boolean {
  const el = e.target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA" || el.isContentEditable === true;
}
