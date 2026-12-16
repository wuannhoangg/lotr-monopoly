// Hộp thoại "Thiết lập" (nút bánh răng): âm thanh, âm lượng, nhạc nền, đồ họa, ngôn ngữ, hướng dẫn, về menu.
// Dùng được cả ở màn hình khởi đầu (không có onMenu) và trong ván (có onMenu).
import { useEffect } from "react";
import { useStore, type Quality } from "../store";
import { useQuality } from "../world/quality";
import { SPEED_OPTIONS, setFxSpeed, useFxSpeed } from "../fx/speed";
import { setCameraMode, useCameraMode, type CameraMode } from "../world/cameraMode";
import { Corners, RuneDivider } from "./Ornaments";
import { Icon } from "./icons";
import "./phone-menu.css";

const QUALITY_OPTIONS: { id: Quality; label: string; desc: string }[] = [
  { id: "low", label: "Thấp", desc: "Ít bóng đổ và hạt, phù hợp máy yếu hoặc điện thoại" },
  { id: "med", label: "Vừa", desc: "Cân bằng giữa hình ảnh và tốc độ" },
  { id: "high", label: "Cao", desc: "Toàn bộ hiệu ứng, bóng đổ và hạt đầy đủ" },
  { id: "auto", label: "Tự động", desc: "Bắt đầu ở mức Vừa, tự hạ mức khi khung hình rớt xuống dưới 40 FPS" },
];

const CAMERA_CHOICES: { id: CameraMode; label: string; desc: string }[] = [
  { id: "fixed", label: "Cố định", desc: "Nhìn từ trên xuống, khung toàn bàn cờ; không xoay. Phù hợp điện thoại." },
  { id: "free", label: "Tự do", desc: "Xoay, kéo và phóng to bàn cờ bằng chuột hoặc ngón tay." },
];

export function SettingsModal({
  onClose,
  onMenu,
  onTutorial,
}: {
  onClose: () => void;
  /** In-game only: go back to the start screen (the game stays saved) */
  onMenu?: () => void;
  /** Re-open the first-time tutorial */
  onTutorial?: () => void;
}) {
  const muted = useStore((s) => s.muted);
  const toggleMute = useStore((s) => s.toggleMute);
  const prefs = useStore((s) => s.prefs);
  const { level } = useQuality();
  const setPrefs = useStore((s) => s.setPrefs);
  const speed = useFxSpeed();
  const camera = useCameraMode();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="modal-mask settings-mask" onClick={onClose}>
      <div
        className="panel modal settings-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Thiết lập"
        onClick={(e) => e.stopPropagation()}
      >
        <Corners />
        <h3>
          <Icon name="settings" size={18} /> Thiết lập
        </h3>

        <div className="settings-body">
        <section className="settings-sec">
          <div className="settings-row">
            <span className="settings-label">Âm thanh</span>
            <button
              className={"settings-toggle" + (!muted ? " on" : "")}
              aria-pressed={!muted}
              onClick={toggleMute}
            >
              {muted ? "Tắt" : "Bật"}
            </button>
          </div>
          <div className="settings-row">
            <label className="settings-label" htmlFor="set-volume">
              Âm lượng <b>{Math.round(prefs.volume * 100)}%</b>
            </label>
            <input
              id="set-volume"
              type="range"
              min={0}
              max={100}
              step={5}
              value={Math.round(prefs.volume * 100)}
              disabled={muted}
              onChange={(e) => setPrefs({ volume: Number(e.target.value) / 100 })}
            />
          </div>
          <div className="settings-row">
            <span className="settings-label">Nhạc nền (ambient)</span>
            <button
              className={"settings-toggle" + (prefs.music ? " on" : "")}
              aria-pressed={prefs.music}
              onClick={() => setPrefs({ music: !prefs.music })}
            >
              {prefs.music ? "Bật" : "Tắt"}
            </button>
          </div>
        </section>

        <RuneDivider />

        <section className="settings-sec">
          <div className="settings-label">Chất lượng đồ họa</div>
          <div className="settings-seg" role="radiogroup" aria-label="Chất lượng đồ họa">
            {QUALITY_OPTIONS.map((q) => (
              <button
                key={q.id}
                role="radio"
                aria-checked={prefs.quality === q.id}
                className={prefs.quality === q.id ? "on" : ""}
                title={q.desc}
                onClick={() => setPrefs({ quality: q.id })}
              >
                {q.label}
              </button>
            ))}
          </div>
          <p className="settings-note">
            {QUALITY_OPTIONS.find((q) => q.id === prefs.quality)?.desc}
            {prefs.quality === "auto" && ` Mức hiện tại: ${QUALITY_OPTIONS.find((q) => q.id === level)?.label ?? level}.`}
          </p>
        </section>

        <RuneDivider />

        <section className="settings-sec">
          <div className="settings-label">
            <Icon name="speed" size={15} /> Tốc độ di chuyển và hoạt cảnh
          </div>
          <div className="settings-seg settings-seg-5" role="radiogroup" aria-label="Tốc độ di chuyển">
            {SPEED_OPTIONS.map((o) => (
              <button
                key={o.id}
                role="radio"
                aria-checked={speed === o.id}
                className={speed === o.id ? "on" : ""}
                title={o.id === "off" ? "Không có hoạt cảnh, chỉ hiện thông báo" : `${o.mult}x`}
                onClick={() => setFxSpeed(o.id)}
              >
                {o.label}
              </button>
            ))}
          </div>
          <p className="settings-note">
            {speed === "off"
              ? "Quân cờ nhảy ngay, không có hoạt cảnh; chỉ hiện thông báo ngắn."
              : `Mỗi ô đi mất khoảng ${(0.25 / (SPEED_OPTIONS.find((o) => o.id === speed)?.mult ?? 1)).toFixed(2).replace(".", ",")} giây. Thường là mặc định.`}
          </p>
        </section>

        <RuneDivider />

        <section className="settings-sec">
          <div className="settings-label">Góc nhìn bàn cờ</div>
          <div className="settings-seg" role="radiogroup" aria-label="Góc nhìn bàn cờ">
            {CAMERA_CHOICES.map((c) => (
              <button
                key={c.id}
                role="radio"
                aria-checked={camera === c.id}
                className={camera === c.id ? "on" : ""}
                title={c.desc}
                onClick={() => setCameraMode(c.id)}
              >
                {c.label}
              </button>
            ))}
          </div>
          <p className="settings-note">{CAMERA_CHOICES.find((c) => c.id === camera)?.desc}</p>
        </section>

        <RuneDivider />

        <section className="settings-sec">
          <div className="settings-row">
            <span className="settings-label">Ngôn ngữ</span>
            <span className="settings-static">Tiếng Việt</span>
          </div>
        </section>
        </div>

        <div className="btn-row settings-foot">
          {onTutorial && <button onClick={onTutorial}>📖 Xem lại hướng dẫn</button>}
          {onMenu && <button onClick={onMenu}>Về menu chính</button>}
          <button className="primary" onClick={onClose}>
            Đóng
          </button>
        </div>
      </div>
    </div>
  );
}
