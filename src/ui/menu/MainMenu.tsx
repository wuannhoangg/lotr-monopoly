// Màn hình đầu: tiêu đề, cột nút (bàn phím: mũi tên lên/xuống, Enter), chân trang.
import { useEffect, useMemo, useRef, useState } from "react";
import { initSound } from "../../fx/sound";
import { peekSave, useStore } from "../../store";
import { Corners, RuneDivider } from "../Ornaments";
import { APP_BUILD_LABEL, APP_VERSION } from "./menuConfig";
import { useMenu } from "./menuState";
import { hoverTick, pressTick } from "./menuSfx";
import { QuickStartModal, shouldAutoShowQuickStart } from "../QuickStart";
import { HistoryModal } from "../HistoryModal";
import "../phone-menu.css";

type Id = "create" | "join" | "solo" | "continue" | "settings" | "quick" | "history" | "howto" | "credits" | "exit";
interface Item {
  id: Id;
  label: string;
  hint: string;
  primary?: boolean;
}

export function MainMenu() {
  const hasSave = useStore((s) => s.hasSave);
  const continueGame = useStore((s) => s.continueGame);
  const save = useMemo(() => (hasSave ? peekSave() : null), [hasSave]);
  const go = useMenu((s) => s.go);
  const open = useMenu((s) => s.open);
  const setHot = useMenu((s) => s.setHot);
  const [note, setNote] = useState<string | null>(null);
  const [quickOpen, setQuickOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const items: Item[] = [
    { id: "create", label: "Tạo phòng", hint: "Mời bạn bè", primary: true },
    { id: "join", label: "Tham gia phòng", hint: "Nhập mã 5 ký tự" },
    { id: "solo", label: "Chơi một mình", hint: "Đấu với máy" },
    ...(save ? [{ id: "continue" as const, label: "Tiếp tục ván", hint: `Vòng ${save.round}` }] : []),
    { id: "settings", label: "Cài đặt", hint: "Âm thanh, đồ họa" },
    { id: "quick", label: "Luật nhanh", hint: "30 giây là chơi được" },
    { id: "history", label: "Lịch sử ván", hint: "Các ván đã chơi" },
    { id: "howto", label: "Hướng dẫn", hint: "Năm bước căn bản" },
    { id: "credits", label: "Ghi công", hint: "Tác giả, giấy phép" },
    { id: "exit", label: "Thoát", hint: "" },
  ];

  useEffect(() => {
    initSound(); // nạp âm thanh WebAudio (idempotent); nhạc nền do applyPrefs trong App quản lý
    refs.current[0]?.focus({ preventScroll: true });
  }, []);

  // Lần đầu vào game: hiện hướng dẫn 30 giây
  useEffect(() => {
    if (shouldAutoShowQuickStart()) setQuickOpen(true);
  }, []);

  // Phím mũi tên đổi nút; bỏ qua khi có hộp thoại mở
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (useMenu.getState().modal) return;
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const list = refs.current.filter((b): b is HTMLButtonElement => !!b && !b.disabled);
      if (!list.length) return;
      e.preventDefault();
      const i = list.indexOf(document.activeElement as HTMLButtonElement);
      const next = e.key === "ArrowDown" ? (i + 1) % list.length : (i - 1 + list.length) % list.length;
      list[i < 0 ? 0 : next].focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const act = (id: Id) => {
    pressTick();
    setNote(null);
    switch (id) {
      case "create":
        go("create");
        break;
      case "join":
        go("join");
        break;
      case "solo":
        go("setup");
        break;
      case "continue":
        if (!continueGame()) setNote("Không đọc được ván đã lưu. Hãy bắt đầu ván mới.");
        break;
      case "settings":
        open("settings");
        break;
      case "quick":
        setQuickOpen(true);
        break;
      case "history":
        setHistoryOpen(true);
        break;
      case "howto":
        open("howto");
        break;
      case "credits":
        open("credits");
        break;
      case "exit":
        open("exit");
        break;
    }
  };

  return (
    <main className="menu-home">
      <section className="menu-hero">
        <p className="menu-kicker">Lấy cảm hứng từ J.R.R. Tolkien</p>
        <h1 className="menu-title" aria-label="Trung Địa Tỷ Phú">
          <span>Trung Địa</span>
          <span className="menu-title-2">Tỷ Phú</span>
        </h1>
        <p className="menu-subtitle">Cuộc chiến giành lãnh địa</p>
        <RuneDivider />
      </section>

      <nav className="menu-nav" aria-label="Menu chính">
        {items.map((it, i) => (
          <button
            key={it.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            className={"menu-btn" + (it.primary ? " primary" : "")}
            onClick={() => act(it.id)}
            onMouseEnter={() => {
              hoverTick();
              if (it.primary) setHot(true);
            }}
            onMouseLeave={() => setHot(false)}
            onFocus={() => {
              if (it.primary) setHot(true);
            }}
            onBlur={() => setHot(false)}
          >
            <span className="menu-btn-label">{it.label}</span>
            {it.hint && <span className="menu-btn-hint">{it.hint}</span>}
          </button>
        ))}
        {note && (
          <p className="menu-note" role="status">
            {note}
          </p>
        )}
      </nav>

      <footer className="menu-foot">
        <span>
          v{APP_VERSION} · {APP_BUILD_LABEL}
        </span>
        <span>Dự án fan lấy cảm hứng từ Tolkien · phi thương mại</span>
      </footer>
      <Corners size={44} />
      <HistoryModal open={historyOpen} onClose={() => setHistoryOpen(false)} />
      <QuickStartModal
        open={quickOpen}
        onClose={() => setQuickOpen(false)}
        onOpenFullRules={() => {
          setQuickOpen(false);
          open("howto");
        }}
      />
    </main>
  );
}
