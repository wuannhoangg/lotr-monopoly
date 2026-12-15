// Hướng dẫn lần đầu: lớp phủ toàn màn hình, 5 bước, có thể bỏ qua bất kỳ lúc nào.
// Trạng thái "đã xem" chỉ được ghi qua markTutorialDone() (do phía gọi quyết định khi đóng).
import { useEffect, useId, useRef, useState } from "react";
import { Corners } from "./Ornaments";
import { isTypingTarget } from "./keyGuard";
import "./Tutorial.css";

interface TutorialStep {
  icon: string;
  title: string;
  text: string;
}

const STEPS: TutorialStep[] = [
  {
    icon: "🎲",
    title: "Gieo xúc xắc",
    text: "Bấm nút 🎲 Gieo xúc xắc ở thanh dưới để di chuyển hero trên bàn cờ. Đi qua ô Bag End (Khởi hành) để nhận 200 đồng vàng.",
  },
  {
    icon: "🏘️",
    title: "Mua và xây dựng",
    text: "Đứng trên ô đất chưa có chủ, bấm Mua để sở hữu. Mua đủ một nhóm vùng để tăng tiền thuê; dùng nút Xây dựng để dựng tháp canh và thành trì.",
  },
  {
    icon: "⚔️",
    title: "Chiến tranh và vây hãm",
    text: "Đứng trên đất của người khác, nếu bạn có quân, bạn có thể trả tiền thuê hoặc tấn công. Chọn chiến thuật và xem dự báo trước khi đánh. Đất có Bảo hộ không thể bị xâm chiếm.",
  },
  {
    icon: "🔮",
    title: "Anh hùng và phép thuật",
    text: "Anh hùng 🧙 dùng vàng để niệm phép trong Sách Phép: phép càng mạnh càng đắt và có thời gian hồi. Mỗi lượt chỉ được một phép; đại chiêu hồi sau vài vòng.",
  },
  {
    icon: "💍",
    title: "Chiếc Nhẫn Duy Nhất",
    text: "Nhẫn xuất hiện qua lá bài Cơ hội. Người giữ nhẫn chịu sự ô nhiễm mỗi lượt nhưng trả nửa tiền thuê. Đưa nhẫn tới Orodruin (ô Gorgoroth) và giữ đến hết 3 vòng để giành chiến thắng.",
  },
];

const LAST = STEPS.length - 1;

export function TutorialOverlay({ onClose }: { onClose: () => void }) {
  const [step, setStep] = useState(0);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const current = STEPS[step];
  const isLast = step === LAST;

  // Nút chính nhận focus khi mở, để Enter hoạt động ngay
  useEffect(() => {
    primaryRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Phím gõ trong ô nhập (chat, tên...) không phải thao tác của hướng dẫn
      if (isTypingTarget(e)) return;
      if (e.key === "Escape") {
        onClose();
      } else if (e.key === "ArrowRight") {
        setStep((s) => Math.min(s + 1, LAST));
      } else if (e.key === "ArrowLeft") {
        setStep((s) => Math.max(s - 1, 0));
      } else if (e.key === "Enter") {
        // Khi focus đang ở một nút, Enter đã kích hoạt click của nút đó; tránh xử lý hai lần
        if (e.target instanceof HTMLButtonElement) return;
        if (step >= LAST) onClose();
        else setStep((s) => Math.min(s + 1, LAST));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, step]);

  const handlePrimary = () => {
    if (isLast) onClose();
    else setStep((s) => Math.min(s + 1, LAST));
  };

  return (
    <div className="tut-overlay">
      <div
        className="panel modal tut-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <Corners />
        <div className="tut-icon" aria-hidden="true">
          {current.icon}
        </div>
        <h3 id={titleId} className="tut-title">
          {current.title}
        </h3>
        <p className="tut-text">{current.text}</p>

        <div className="tut-dots" role="group" aria-label={`Bước ${step + 1}/${STEPS.length}`}>
          {STEPS.map((s, i) => (
            <span
              key={s.title}
              className={"tut-dot" + (i === step ? " on" : "")}
              aria-current={i === step ? "step" : undefined}
            />
          ))}
        </div>

        <div className="btn-row tut-actions">
          {step > 0 && (
            <button type="button" onClick={() => setStep((s) => Math.max(s - 1, 0))}>
              Quay lại
            </button>
          )}
          <button type="button" className="primary" ref={primaryRef} onClick={handlePrimary}>
            {isLast ? "Bắt đầu chơi" : "Tiếp"}
          </button>
        </div>
        <div className="tut-skip">
          <button type="button" className="tut-skip-btn" onClick={onClose}>
            Bỏ qua hướng dẫn
          </button>
        </div>
      </div>
    </div>
  );
}
