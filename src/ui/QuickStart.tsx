// "Chơi nhanh · 30 giây": 5 thẻ ngắn cho người mới. Nội dung bám LUAT-CHOI-NHANH.md.
import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { Corners } from "./Ornaments";
import { markQuickStartSeen } from "./quickStartSeen";
import "./quickstart.css";

export { shouldAutoShowQuickStart, markQuickStartSeen } from "./quickStartSeen";

interface QuickCard {
  icon: string;
  title: string;
  text: string;
}

const CARDS: QuickCard[] = [
  {
    icon: "🎲",
    title: "Gieo xúc xắc, đi theo tổng",
    text: "Ra đôi thì được gieo tiếp, ra đôi 3 lần liền bị bắt vào ngục. Mỗi lần qua Khởi hành nhận 200 vàng.",
  },
  {
    icon: "🏰",
    title: "Đất trống: mua hoặc đấu giá",
    text: "Không mua thì ô được đấu giá cho mọi người. Có đủ cả nhóm màu thì tiền thuê gấp đôi và xây được thành lũy.",
  },
  {
    icon: "⚔️",
    title: "Đất người khác: trả thuê hoặc đánh",
    text: "Có quân thì có thể xâm lược thay vì trả thuê. Trả 30 vàng để do thám thế trận phòng thủ trước khi đánh.",
  },
  {
    icon: "🧙",
    title: "Anh hùng chính là quân cờ của bạn",
    text: "Đứng trên đất của mình để chiêu mộ quân và đổi thế trận. Niệm phép bằng vàng, mỗi lượt một phép.",
  },
  {
    icon: "💍",
    title: "Thắng bằng cách nào?",
    text: "Làm mọi đối thủ phá sản, hoặc mang Chiếc Nhẫn tới Gorgoroth và giữ 3 vòng. Cầm Nhẫn thì Nazgûl sẽ săn bạn.",
  },
];

export function QuickStartModal({
  open,
  onClose,
  onOpenFullRules,
}: {
  open: boolean;
  onClose: () => void;
  onOpenFullRules?: () => void;
}) {
  const titleId = useId();
  const mainBtn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        markQuickStartSeen();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    mainBtn.current?.focus({ preventScroll: true });
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const done = () => {
    markQuickStartSeen();
    onClose();
  };

  return createPortal(
    <div className="modal-mask" onClick={done}>
      <div
        className="panel modal wide quickstart"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
      >
        <Corners />
        <button type="button" className="qs-close" aria-label="Đóng" onClick={done}>
          ✕
        </button>
        <h3 id={titleId}>Chơi nhanh · 30 giây</h3>
        <p className="qs-lead">Đọc 5 điều này là bạn vào ván được. Phần còn lại học dần trong lúc chơi.</p>
        <ol className="qs-list">
          {CARDS.map((c, i) => (
            <li key={c.title} className="qs-card">
              <span className="qs-num" aria-hidden="true">
                {i + 1}
              </span>
              <span className="qs-icon" aria-hidden="true">
                {c.icon}
              </span>
              <div className="qs-body">
                <strong>{c.title}</strong>
                <span>{c.text}</span>
              </div>
            </li>
          ))}
        </ol>
        <p className="qs-tip">
          <b>Mẹo:</b> cần tiền gấp thì thế chấp đất hoặc bán thành lũy; có thể giao dịch đất với người chơi khác.
        </p>
        <div className="qs-actions">
          {onOpenFullRules && (
            <button
              type="button"
              className="qs-link"
              onClick={() => {
                markQuickStartSeen();
                onOpenFullRules();
              }}
            >
              Xem luật đầy đủ ›
            </button>
          )}
          <button type="button" className="primary" ref={mainBtn} onClick={done}>
            Đã hiểu
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
