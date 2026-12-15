// Bộ điều hướng của phần menu (mọi màn khi chưa có ván): nền 3D, màn hiện tại, hộp thoại, link mời.
import { useEffect, useRef } from "react";
import "./menu.css";
import { SettingsModal } from "../Settings";
import { TutorialOverlay } from "../Tutorial";
import { Setup } from "../Setup";
import { CreateRoom } from "./CreateRoom";
import { JoinRoom } from "./JoinRoom";
import { Lobby } from "./Lobby";
import { MainMenu } from "./MainMenu";
import { MenuScene } from "./MenuScene";
import { CreditsModal, ExitModal } from "./menuModals";
import { readJoinCodeFromHash } from "./menuConfig";
import { useMenu } from "./menuState";
import { resumeSavedHost, savedRoomHint, useLobby } from "../../net/lobbyStore";
import { useStore } from "../../store";

export function MenuRoot() {
  const view = useMenu((s) => s.view);
  const modal = useMenu((s) => s.modal);
  const lobbyStatus = useLobby((s) => s.status);

  // Phòng đã lưu của tab này (tải lại trang): chủ phòng mở lại đúng phòng, khách vào lại ghế bằng token.
  // Khai báo trước effect link mời bên dưới: effect đó xóa hash, nên phải đọc hash trước khi nó chạy.
  useEffect(() => {
    if (readJoinCodeFromHash() !== null) return; // link mời thắng phòng đã lưu
    const saved = savedRoomHint();
    if (!saved) return;
    if (saved.role === "host") {
      // the restore sets status "creating" first (synchronously): the lobby screen then shows "Đang tạo phòng…",
      // never the idle state with no seats. A failure shows the closed screen with the reason.
      void resumeSavedHost();
      useMenu.getState().go("lobby");
    } else {
      useMenu.getState().openJoin(saved.code);
    }
  }, []);

  // Link mời #join=CODE: mở thẳng màn nhập mã (cũng khi hash đổi lúc đang mở trang).
  // Hash được xóa ngay sau khi đọc, để quay lại menu từ ván không mở lại màn nhập mã.
  useEffect(() => {
    const check = () => {
      const code = readJoinCodeFromHash();
      if (code === null) return;
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      useMenu.getState().openJoin(code);
    };
    check();
    window.addEventListener("hashchange", check);
    return () => window.removeEventListener("hashchange", check);
  }, []);

  // Sảnh theo trạng thái phòng: vào được thì sang sảnh; rời phòng thì về menu
  useEffect(() => {
    const m = useMenu.getState();
    if ((view === "create" || view === "join") && lobbyStatus === "lobby") m.go("lobby");
    if (view === "lobby" && lobbyStatus === "idle") m.go("menu");
  }, [view, lobbyStatus]);

  // Rời màn tạo/tham gia lúc đang chờ mạng: hủy thao tác đó, để ván một người không bị khóa ở chế độ mạng.
  // Chỉ khi vừa rời màn tạo/tham gia: lúc mở trang (hoặc khi React chạy lại effect) không được hủy phòng đang khôi phục.
  const lastView = useRef(view);
  useEffect(() => {
    const prev = lastView.current;
    lastView.current = view;
    if (prev !== "create" && prev !== "join") return;
    if (view === "lobby") return;
    const st = useLobby.getState();
    if (st.status !== "joining" && st.status !== "creating") return;
    if (st.status === "joining") st.cancelJoin();
    // Hủy xong thì trả store về chế độ một người nếu chưa có ván mạng (client.leave() không tự làm việc này)
    void st.leaveRoom().then(() => {
      const game = useStore.getState();
      if (!game.game) game.setNetMode("local");
    });
  }, [view]);

  // Esc ở màn tạo/tham gia/thiết lập: quay lại menu (sảnh tự hỏi trước khi rời)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const m = useMenu.getState();
      if (m.modal) return;
      if (m.view === "create" || m.view === "join") m.go("menu");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const go = useMenu((s) => s.go);
  const close = useMenu((s) => s.close);
  const onSetup = view === "setup";

  return (
    <div className={`menu-root view-${view}`}>
      {!onSetup && (
        <>
          <div className="menu-canvas-wrap">
            <MenuScene />
          </div>
          <div className="menu-veil" aria-hidden="true" />
        </>
      )}
      <div key={view} className="menu-screen">
        {view === "menu" && <MainMenu />}
        {view === "create" && (
          <div className="screen-center">
            <CreateRoom />
          </div>
        )}
        {view === "join" && (
          <div className="screen-center">
            <JoinRoom />
          </div>
        )}
        {view === "lobby" && (
          <div className="screen-center lobby-center">
            <Lobby />
          </div>
        )}
        {view === "setup" && <Setup onBack={() => go("menu")} />}
      </div>

      {modal === "settings" && <SettingsModal onClose={close} />}
      {modal === "howto" && <TutorialOverlay onClose={close} />}
      {modal === "credits" && <CreditsModal onClose={close} />}
      {modal === "exit" && <ExitModal onClose={close} />}
    </div>
  );
}
