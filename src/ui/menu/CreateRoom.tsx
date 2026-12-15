// Màn "Tạo phòng": nhập tên, chọn chủng tộc, tạo phòng và sang sảnh (chủ phòng là ghế 0).
import { useEffect, useState, type FormEvent } from "react";
import { Corners, RingIcon, RuneDivider } from "../Ornaments";
import { S } from "../strings";
import { RacePicker } from "./RacePicker";
import { useMenu } from "./menuState";
import { useLobby } from "../../net/lobbyStore";
import { pressTick } from "./menuSfx";

export function CreateRoom() {
  const status = useLobby((s) => s.status);
  const error = useLobby((s) => s.error);
  const go = useMenu((s) => s.go);
  const [name, setName] = useState<string>(S.setup.defaultHumanName);
  const [race, setRace] = useState(0);
  const busy = status === "creating";

  // Lỗi cũ từ lần trước không còn hiện ở đây
  useEffect(() => {
    if (useLobby.getState().status === "error") useLobby.getState().clearError();
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    pressTick();
    await useLobby.getState().createRoom(name.trim() || S.setup.defaultHumanName);
    // Sau khi có phòng, đặt chủng tộc đã chọn cho ghế của mình
    if (useLobby.getState().status !== "error") useLobby.getState().setMySeatInfo({ race });
  };

  return (
    <form className="screen-card panel oak" onSubmit={submit} aria-labelledby="create-title">
      <Corners size={36} />
      <header className="screen-head">
        <h2 id="create-title">
          <RingIcon size={20} /> Tạo phòng mới
        </h2>
        <RuneDivider />
        <p className="screen-lead">
          Bạn sẽ là chủ phòng. Mời bạn bè bằng mã hoặc link, thêm AI cho ghế trống rồi bấm Bắt đầu.
        </p>
      </header>

      <label className="field">
        <span className="field-label">Tên của bạn</span>
        <input
          value={name}
          maxLength={18}
          autoFocus
          onChange={(e) => setName(e.target.value)}
          placeholder={S.setup.namePlaceholder}
          disabled={busy}
        />
      </label>

      <div className="field">
        <span className="field-label">Chọn chủng tộc</span>
        <RacePicker value={race} onPick={setRace} disabled={busy} />
      </div>

      {status === "error" && error && (
        <p className="code-msg error" role="alert">
          {error}
        </p>
      )}

      <div className="screen-actions">
        <button type="button" onClick={() => go("menu")} disabled={busy}>
          Quay lại
        </button>
        <button type="submit" className="primary big" disabled={busy}>
          {busy ? "Đang tạo phòng…" : "Tạo phòng"}
        </button>
      </div>
    </form>
  );
}
