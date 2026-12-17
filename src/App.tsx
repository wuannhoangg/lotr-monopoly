import { useEffect, useState } from "react";
import { useStore } from "./store";
import { Scene } from "./components/Scene";
import { Hud } from "./ui/Hud";
import { ChronicleRail, LogPanel } from "./ui/LogPanel";
import { MenuRoot } from "./ui/menu/MenuRoot";
import { returnToMenu } from "./ui/menu/menuState";
import {
  AuctionModal,
  BackpackModal,
  BuyModal,
  CardModal,
  CardToast,
  ManageModal,
  TradeModal,
  TradeResponseModal,
} from "./ui/Modals";
import { SiegeModal } from "./ui/Siege";
import { FortressContent } from "./ui/Fortress";
import { HeroContent } from "./ui/Hero";
import { RingDuelModal } from "./ui/RingUi";
import { BattleReport } from "./ui/BattleReport";
import { GameOverModal } from "./ui/GameOver";
import { SettingsModal } from "./ui/Settings";
import { TutorialOverlay } from "./ui/Tutorial";
import { isTutorialDone, markTutorialDone, whenSceneSettled } from "./ui/tutorialState";
import { applyPrefs } from "./ui/prefsApply";
import { toggleCameraMode } from "./ui/CameraToggle";
import { DockFrame } from "./ui/WarCommon";
import type { DockKind } from "./ui/warLogic";
import { S } from "./ui/strings";
import { NetDock } from "./ui/NetDock";
import { NetStatus } from "./ui/NetStatus";
import { isTypingTarget } from "./ui/keyGuard";
import { PhoneMode } from "./ui/PhoneMode";
import { LandWikiModal, TileInspectModal } from "./ui/LandWikiModal";
import { EmoteLayer } from "./ui/Emotes";
import { useLobby } from "./net/lobbyStore";

export default function App() {
  const game = useStore((s) => s.game);
  const pieces = useStore((s) => s.pieces);
  const prefs = useStore((s) => s.prefs);
  const muted = useStore((s) => s.muted);
  const [managing, setManaging] = useState(false);
  const [trading, setTrading] = useState(false);
  const [backpack, setBackpack] = useState(false);
  const [cardView, setCardView] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState(false);
  /** Bảng bên phải đang mở (thành trì / anh hùng) và có thu gọn không */
  const [dock, setDock] = useState<DockKind | null>(null);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const started = game !== null;
  const lobbySeats = useLobby((s) => s.gameSeats);

  // Âm lượng, nhạc nền, đồ họa theo thiết lập
  useEffect(() => {
    applyPrefs(prefs, muted);
  }, [prefs, muted]);

  // Hướng dẫn lần đầu: hiện khi bắt đầu một ván nếu chưa từng xem, sau khi cảnh 3D đã ổn định (không hiện lúc đang tải)
  useEffect(() => {
    if (!started || isTutorialDone()) return;
    return whenSceneSettled(() => setTutorialOpen(true));
  }, [started]);

  // Phím tắt: F thành trì, H anh hùng, M tắt/bật âm thanh, C đổi góc nhìn, Esc đóng bảng và hộp thoại (bỏ qua khi đang gõ trong ô nhập)
  useEffect(() => {
    const toggleDock = (k: DockKind) => {
      setDock((d) => (d === k ? null : k));
      setDockCollapsed(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (isTypingTarget(e)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "Escape") {
        setDock(null);
        setManaging(false);
        setTrading(false);
        setBackpack(false);
        setCardView(false);
        useStore.getState().setInspectedTile(null);
        useStore.getState().setWikiOpen(false);
      }
      else if (e.key === "f" || e.key === "F") toggleDock("fort");
      else if (e.key === "h" || e.key === "H") toggleDock("hero");
      else if (e.key === "m" || e.key === "M") useStore.getState().toggleMute();
      else if (e.key === "c" || e.key === "C") toggleCameraMode();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const closeTutorial = () => {
    markTutorialDone();
    setTutorialOpen(false);
  };

  // Chưa có ván: menu chính, chơi một mình, tạo/tham gia phòng (src/ui/menu)
  if (!game)
    return (
      <>
        <MenuRoot />
        <NetStatus />
        <PhoneMode />
      </>
    );

  const onDock = (k: DockKind) => {
    setDock((d) => (d === k ? null : k));
    setDockCollapsed(false);
  };

  return (
    <div className="app">
      <Scene game={game} pieces={pieces} />
      {/* Viền tối + hạt giấy phủ quanh màn hình (không nhận chuột) */}
      <div className="hud-vignette" aria-hidden="true" />
      <Hud
        onManage={() => setManaging(true)}
        onTrade={() => setTrading(true)}
        onBackpack={() => setBackpack(true)}
        onCard={() => setCardView(true)}
        onSettings={() => setSettingsOpen(true)}
        onTutorial={() => setTutorialOpen(true)}
        dock={dock}
        onDock={onDock}
      />
      {/* Cột bên phải: bảng chức năng (nếu mở) đứng trên biên niên sử */}
      <ChronicleRail className={"wu-rail" + (dock ? " has-dock" : "")}>
        {dock && (
          <DockFrame
            icon={dock === "fort" ? "🏰" : "🧙"}
            title={dock === "fort" ? S.war.hud.fortress : S.war.hud.hero}
            collapsed={dockCollapsed}
            onToggle={() => setDockCollapsed((c) => !c)}
            onClose={() => setDock(null)}
          >
            {dock === "fort" ? <FortressContent /> : <HeroContent />}
          </DockFrame>
        )}
        <LogPanel dockOpen={!!dock} />
      </ChronicleRail>
      <CardToast />
      <BuyModal />
      <AuctionModal />
      <TradeResponseModal />
      <SiegeModal />
      <RingDuelModal />
      <BattleReport />
      {managing && <ManageModal onClose={() => setManaging(false)} />}
      {trading && <TradeModal onClose={() => setTrading(false)} />}
      {backpack && <BackpackModal onClose={() => setBackpack(false)} />}
      {cardView && <CardModal onClose={() => setCardView(false)} />}
      {settingsOpen && (
        <SettingsModal
          onClose={() => setSettingsOpen(false)}
          onMenu={() => {
            setSettingsOpen(false);
            returnToMenu();
          }}
          onTutorial={() => {
            setSettingsOpen(false);
            setTutorialOpen(true);
          }}
        />
      )}
      {tutorialOpen && <TutorialOverlay onClose={closeTutorial} />}
      <TileInspectModal />
      <LandWikiModal />
      <EmoteLayer gameSeats={lobbySeats.length ? lobbySeats : game.players.map((_, i) => i)} />
      <NetDock variant="game" />
      <NetStatus />
      <GameOverModal />
      <PhoneMode />
    </div>
  );
}
