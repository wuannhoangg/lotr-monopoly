// Điều hướng menu chính (không router). Ván đang chơi do store.game quyết định, xem App.tsx.
import { create } from "zustand";
import { useStore } from "../../store";
import { useLobby } from "../../net/lobbyStore";

export type MenuView = "menu" | "create" | "join" | "lobby" | "setup";
export type MenuModal = "settings" | "howto" | "credits" | "exit" | null;

interface MenuNav {
  view: MenuView;
  modal: MenuModal;
  /** Mã thô lấy từ link mời (#join=CODE): ô nhập điền sẵn và tự gửi một lần */
  joinPrefill: string | null;
  /** Nhẫn "nóng lên" khi nút chính được rê chuột / focus */
  hot: boolean;
  go: (view: MenuView) => void;
  open: (modal: Exclude<MenuModal, null>) => void;
  close: () => void;
  openJoin: (code: string | null) => void;
  setHot: (hot: boolean) => void;
}

export const useMenu = create<MenuNav>((set) => ({
  view: "menu",
  modal: null,
  joinPrefill: null,
  hot: false,
  go: (view) => set({ view, modal: null }),
  open: (modal) => set({ modal }),
  close: () => set({ modal: null }),
  openJoin: (code) => set({ view: "join", joinPrefill: code, modal: null }),
  setHot: (hot) => set({ hot }),
}));

/** Về menu chính từ trong ván (giữ nguyên ván đã lưu). Dùng cho nút "Về menu chính". */
export function returnToMenu(): void {
  useMenu.setState({ view: "menu", modal: null, hot: false });
  void useLobby.getState().leaveRoom();
  useStore.getState().leaveToMenu();
}
