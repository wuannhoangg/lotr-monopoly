// Nút đổi góc nhìn bàn cờ: Cố định (khung toàn bàn, không xoay) / Tự do (xoay, kéo, phóng to). Phím C.
import { getCameraMode, setCameraMode, useCameraMode, type CameraMode } from "../world/cameraMode";
import { Icon } from "./icons";

export const CAMERA_LABEL: Record<CameraMode, string> = { fixed: "Cố định", free: "Tự do" };

/** Đổi chế độ máy quay (dùng cho nút và phím tắt C) */
export function toggleCameraMode(): void {
  setCameraMode(getCameraMode() === "fixed" ? "free" : "fixed");
}

export function CameraToggle() {
  const mode = useCameraMode();
  const label = `Góc nhìn: ${CAMERA_LABEL[mode]}`;
  return (
    <button
      className={"panel mute-btn camera-btn" + (mode === "free" ? " active" : "")}
      onClick={toggleCameraMode}
      title={`${label} (nhấn C để đổi)`}
      aria-label={label}
      aria-pressed={mode === "free"}
    >
      <Icon name="camera" size={18} />
    </button>
  );
}
