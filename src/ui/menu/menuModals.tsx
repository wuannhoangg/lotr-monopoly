// Hộp thoại của menu chính: Ghi công và Thoát (trên web chỉ thử đóng tab).
import { useEffect, useState } from "react";
import { Corners, RuneDivider } from "../Ornaments";
import { REPO_URL } from "./menuConfig";

function useEscape(onClose: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
}

export function CreditsModal({ onClose }: { onClose: () => void }) {
  useEscape(onClose);
  return (
    <div className="modal-mask" onClick={onClose}>
      <div
        className="panel modal wide credits-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="credits-title"
        onClick={(e) => e.stopPropagation()}
      >
        <Corners />
        <h3 id="credits-title">Ghi công</h3>
        <RuneDivider />
        <div className="credits-body">
          <p>
            <b>Trung Địa Tỷ Phú</b> là một dự án fan lấy cảm hứng từ thế giới của J.R.R. Tolkien. Dự án phi thương mại,
            không liên kết với các chủ sở hữu bản quyền của Tolkien.
          </p>
          <h4>Mô hình 3D</h4>
          <p>
            Phần lớn mô hình tải từ Poly Pizza, đa số theo CC0 1.0 hoặc CC-BY 3.0. Tác giả gồm Quaternius, Poly by
            Google, Polygonal Mind, madtrollstudio, Eric Oudin, joney_lol, Robert Mirabelle và nhiều người khác. Bảng đầy
            đủ và giấy phép từng mô hình nằm trong <code>public/CREDITS.md</code>.
          </p>
          <h4>Phông chữ</h4>
          <p>Cinzel, Cinzel Decorative và Crimson Text, đăng tải qua Google Fonts và @fontsource (SIL Open Font License).</p>
          <h4>Âm thanh</h4>
          <p>Toàn bộ âm thanh và nhạc nền được tổng hợp bằng WebAudio trong trình duyệt, không dùng file ngoài.</p>
          <h4>Thư viện</h4>
          <p>React, Three.js, React Three Fiber, Drei, Zustand, GSAP (đều giấy phép MIT hoặc tương đương).</p>
          <h4>Mã nguồn</h4>
          <p>Giấy phép MIT (xem file LICENSE của dự án).</p>
        </div>
        <div className="btn-row settings-foot">
          <a className="btn-link" href={REPO_URL} target="_blank" rel="noopener noreferrer">
            Trang GitHub
          </a>
          <button className="primary" onClick={onClose}>
            Đóng
          </button>
        </div>
      </div>
    </div>
  );
}

export function ExitModal({ onClose }: { onClose: () => void }) {
  const [note, setNote] = useState<string | null>(null);
  useEscape(onClose);
  const tryClose = () => {
    window.close();
    // Trình duyệt chặn đóng tab không do người dùng mở; báo lại sau một nhịp
    window.setTimeout(() => setNote("Trình duyệt chặn tự đóng tab. Hãy đóng tab này bằng tay, cảm ơn bạn đã ghé."), 350);
  };
  return (
    <div className="modal-mask" onClick={onClose}>
      <div
        className="panel modal exit-modal"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="exit-title"
        onClick={(e) => e.stopPropagation()}
      >
        <Corners />
        <h3 id="exit-title">Đóng tab để thoát</h3>
        <p className="exit-text">
          Đây là bản chạy trên web, nên thoát nghĩa là đóng tab. Ván đang chơi (nếu có) vẫn được lưu trên máy này.
        </p>
        {note && (
          <p className="exit-note" role="status">
            {note}
          </p>
        )}
        <div className="btn-row settings-foot">
          <button onClick={onClose}>Ở lại</button>
          <a className="btn-link" href={REPO_URL} target="_blank" rel="noopener noreferrer">
            Về trang GitHub
          </a>
          <button className="primary" onClick={tryClose}>
            Đóng tab
          </button>
        </div>
      </div>
    </div>
  );
}
