// Land inspection + Land Wiki ("Sổ Địa Danh"): tap any tile on the board (owned, enemy, unowned or special) to read
// its full 2D detail card; or open the encyclopedia of all 40 lands, filter/group them by region and jump into details.
import { useState } from "react";
import { useStore } from "../store";
import { BOARD, GROUP_META, ZONE_META, groupIndices } from "../game/board";
import type { ColorGroup, GameState, Tile, TileKind } from "../game/types";
import { rentOf } from "../game/engine";
import { squadsTotal } from "../game/units";
import { PropertyCard } from "./Modals";
import { Corners } from "./Ornaments";
import { useViewer } from "./viewer";
import "./phone-modals.css";

const ICON: Record<TileKind, string> = {
  go: "🏡",
  street: "🏠",
  railroad: "🚪",
  utility: "🔨",
  tax: "💰",
  chance: "🔮",
  community: "📜",
  jail: "⛓",
  parking: "🍺",
  gotojail: "👁",
};

const GROUP_ORDER: ColorGroup[] = ["brown", "lightblue", "pink", "orange", "red", "yellow", "green", "darkblue"];

const SPECIAL_DESC: Partial<Record<TileKind, string>> = {
  go: "Đi qua hoặc dừng tại Bag End, bạn nhận ◈ 200 từ ngân hàng. Đây là điểm khởi đầu của mọi hành trình.",
  chance:
    "Rút một thẻ Palantír và làm theo chỉ dẫn: có thể nhận tiền, bị phạt, bị dịch chuyển bất ngờ hoặc nhận thẻ thoát ngục.",
  community:
    "Rút một cuộn thư của Gandalf và làm theo chỉ dẫn: thường là nhận viện trợ, tiền thưởng hoặc một bất ngờ khác.",
  jail: "Nếu chỉ đi ngang qua, bạn ghé thăm Hầm ngục. Nếu bị tống vào đây, hãy đổ xúc xắc đôi, trả ◈ 50 hoặc dùng thẻ ra tù để thoát.",
  parking: "Quán Ngựa Tung Vó là chốn nghỉ ngơi an toàn — không có sự kiện hay khoản phạt nào khi dừng tại đây.",
  gotojail: "Con Mắt Sauron soi thấy bạn: bạn bị tống ngay vào Hầm ngục Dol Guldur và không nhận ◈ 200 khi đi qua Bag End.",
};

function isBuyable(t: Tile): boolean {
  return t.kind === "street" || t.kind === "railroad" || t.kind === "utility";
}

function levelLabel(houses: number): string {
  if (houses <= 0) return "Đất trống";
  if (houses >= 5) return "Thành trì";
  return `${houses} nhà`;
}

/** Detail body shared by the board-tap modal and the wiki detail view. */
function TileDetailBody({
  game,
  index,
  onPickTile,
}: {
  game: GameState;
  index: number;
  onPickTile?: (index: number) => void;
}) {
  const t = BOARD[index];
  const ts = game.tiles[index];
  const owner = ts.owner !== null && game.players[ts.owner] ? game.players[ts.owner] : null;
  const buyable = isBuyable(t);
  const group = t.group ? GROUP_META[t.group] : null;
  const zone = t.group ? ZONE_META[GROUP_META[t.group].zone] : null;
  const swatch = group?.color ?? (buyable ? "#8a8272" : "#c9a227");
  const garrison = squadsTotal(ts.garrison);

  return (
    <div className="land-detail">
      <div className="land-detail-head" style={{ borderColor: swatch }}>
        <span className="land-detail-icon" style={{ background: swatch }} aria-hidden="true">
          {ICON[t.kind]}
        </span>
        <div className="land-detail-titles">
          <div className="land-detail-name">{t.name}</div>
          <div className="land-detail-zone">{zone ? zone.label : buyable ? "Cổng & Công trình" : "Ô đặc biệt"}</div>
        </div>
      </div>

      {buyable ? (
        <>
          <div className="land-inspect-summary">
            <span className="land-badge land-badge-price">Giá mua ◈ {t.price ?? 0}</span>
            <span className={"land-badge land-badge-owner" + (owner ? "" : " unowned")}>
              {owner ? (
                <>
                  <i className="land-owner-dot" style={{ background: owner.color }} />
                  Chủ sở hữu: {owner.name}
                </>
              ) : (
                "Chưa có chủ — Có thể mua khi đi tới"
              )}
            </span>
            <span className="land-badge">Cấp: {levelLabel(ts.houses)}</span>
            <span className="land-badge">
              {owner
                ? `Thuê hiện tại ◈ ${rentOf(game, index)}`
                : t.rents
                  ? `Thuê đất trống ◈ ${t.rents[0]}`
                  : t.kind === "railroad"
                    ? "Thuê ◈ 25–200"
                    : "Thuê ×4 / ×10 xúc xắc"}
            </span>
            <span className="land-badge">⚔ Đồn trú: {garrison}</span>
            {ts.protectedRounds > 0 && <span className="land-badge land-badge-warn">🛡 Bảo hộ {ts.protectedRounds} vòng</span>}
            {ts.mortgaged && <span className="land-badge land-badge-mortgage">Đang thế chấp</span>}
          </div>

          <PropertyCard game={game} index={index} />

          {group && t.group && (
            <div className="land-group-siblings">
              <div className="land-siblings-title">
                <span className="land-swatch" style={{ background: group.color }} />
                Nhóm {group.label} — tiến độ độc quyền
              </div>
              <div className="land-siblings-grid">
                {groupIndices(t.group).map((i) => {
                  const sib = BOARD[i];
                  const st = game.tiles[i];
                  const so = st.owner !== null && game.players[st.owner] ? game.players[st.owner] : null;
                  return (
                    <button
                      key={i}
                      type="button"
                      className={"land-sibling" + (i === index ? " active" : "")}
                      onClick={() => onPickTile?.(i)}
                      title={`Xem ${sib.name}`}
                    >
                      <span className="land-swatch" style={{ background: group.color }} />
                      <span className="land-sibling-name">{sib.name}</span>
                      <span className={"land-sibling-owner" + (so ? "" : " empty")}>
                        {so ? (
                          <>
                            <i className="land-owner-dot" style={{ background: so.color }} />
                            {so.name}
                          </>
                        ) : (
                          "Trống"
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="land-special-card">
          <div className="land-special-glyph" aria-hidden="true">
            {ICON[t.kind]}
          </div>
          <p className="land-special-text">
            {t.kind === "tax"
              ? `Bạn phải nộp ◈ ${t.taxAmount ?? 0} vào ngân hàng ngay khi dừng tại ô này.`
              : (SPECIAL_DESC[t.kind] ?? "Ô đặc biệt trên bàn cờ Trung Địa.")}
          </p>
        </div>
      )}
    </div>
  );
}

/** Crisp 2D detail card for the tile tapped on the 3D board (any tile: owned, enemy, unowned or special). */
export function TileInspectModal() {
  const inspectedTile = useStore((s) => s.inspectedTile);
  const setInspectedTile = useStore((s) => s.setInspectedTile);
  const setWikiOpen = useStore((s) => s.setWikiOpen);
  const game = useStore((s) => s.game);
  if (!game || inspectedTile === null) return null;

  const close = () => setInspectedTile(null);

  return (
    <div
      className="modal-mask"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="panel modal land-inspect-modal" role="dialog" aria-modal="true" aria-label={BOARD[inspectedTile].name}>
        <Corners />
        <h3 className="land-modal-title">🔍 {BOARD[inspectedTile].name}</h3>
        <TileDetailBody game={game} index={inspectedTile} onPickTile={(i) => setInspectedTile(i)} />
        <div className="btn-row land-modal-footer">
          <button
            type="button"
            onClick={() => {
              setInspectedTile(null);
              setWikiOpen(true);
            }}
          >
            📖 Sổ địa danh (40 ô)
          </button>
          <button type="button" className="primary" onClick={close}>
            Đóng
          </button>
        </div>
      </div>
    </div>
  );
}

type WikiFilter = "all" | "unowned" | "mine" | "owned" | "special";

interface WikiSection {
  key: string;
  title: string;
  color: string;
  indices: number[];
}

/** Full encyclopedia of the 40 lands, grouped by region, with filters and a detail view. */
export function LandWikiModal() {
  const wikiOpen = useStore((s) => s.wikiOpen);
  const setWikiOpen = useStore((s) => s.setWikiOpen);
  const game = useStore((s) => s.game);
  const viewer = useViewer();
  const [filter, setFilter] = useState<WikiFilter>("all");
  const [selected, setSelected] = useState<number | null>(null);
  if (!game || !wikiOpen) return null;

  const myId = viewer.id;
  const ownerOf = (i: number) => {
    const id = game.tiles[i].owner;
    return id !== null && game.players[id] ? game.players[id] : null;
  };

  const matches = (i: number): boolean => {
    const t = BOARD[i];
    const buyable = isBuyable(t);
    const owner = ownerOf(i);
    switch (filter) {
      case "all":
        return true;
      case "special":
        return !buyable;
      case "unowned":
        return buyable && !owner;
      case "owned":
        return buyable && !!owner;
      case "mine":
        return buyable && !!owner && owner.id === myId;
    }
  };

  const counts = {
    all: BOARD.length,
    special: BOARD.filter((t) => !isBuyable(t)).length,
    unowned: BOARD.filter((t) => isBuyable(t) && game.tiles[t.index].owner === null).length,
    owned: BOARD.filter((t) => isBuyable(t) && game.tiles[t.index].owner !== null).length,
    mine: BOARD.filter(
      (t) => isBuyable(t) && game.tiles[t.index].owner !== null && game.tiles[t.index].owner === myId,
    ).length,
  };

  const sections: WikiSection[] = [];
  for (const g of GROUP_ORDER) {
    const meta = GROUP_META[g];
    const indices = BOARD.filter((t) => t.kind === "street" && t.group === g && matches(t.index)).map((t) => t.index);
    if (indices.length) sections.push({ key: g, title: meta.label, color: meta.color, indices });
  }
  const gateways = BOARD.filter((t) => (t.kind === "railroad" || t.kind === "utility") && matches(t.index)).map((t) => t.index);
  if (gateways.length) sections.push({ key: "gateways", title: "Cổng & Công trình", color: "#8a7a55", indices: gateways });
  const specials = BOARD.filter((t) => !isBuyable(t) && matches(t.index)).map((t) => t.index);
  if (specials.length) sections.push({ key: "special", title: "Ô đặc biệt", color: "#b58a2c", indices: specials });

  const close = () => {
    setSelected(null);
    setWikiOpen(false);
  };

  const tabs: { id: WikiFilter; label: string }[] = [
    { id: "all", label: `Tất cả (${counts.all})` },
    { id: "unowned", label: `Chưa có chủ (${counts.unowned})` },
    { id: "mine", label: `Của tôi (${counts.mine})` },
    { id: "owned", label: `Có chủ (${counts.owned})` },
    { id: "special", label: `Ô đặc biệt (${counts.special})` },
  ];

  return (
    <div
      className="modal-mask"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="panel modal wide land-wiki-modal" role="dialog" aria-modal="true" aria-label="Sổ Địa Danh">
        <Corners />
        <h3 className="land-modal-title">📖 Sổ Địa Danh</h3>

        {selected !== null ? (
          <>
            <div className="land-wiki-detail-bar">
              <button type="button" className="land-wiki-back" onClick={() => setSelected(null)}>
                ← Danh sách
              </button>
              <span className="land-wiki-detail-hint">Chi tiết vùng đất</span>
            </div>
            <TileDetailBody
              game={game}
              index={selected}
              onPickTile={(i) => setSelected(i)}
            />
            <div className="btn-row land-modal-footer">
              <button type="button" onClick={() => setSelected(null)}>
                ← Danh sách
              </button>
              <button type="button" className="primary" onClick={close}>
                Đóng
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="land-wiki-filters" role="tablist" aria-label="Lọc vùng đất">
              {tabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={filter === tab.id}
                  className={"land-wiki-tab" + (filter === tab.id ? " active" : "")}
                  onClick={() => setFilter(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="land-wiki-list">
              {sections.length === 0 ? (
                <div className="land-wiki-empty">Không có vùng đất nào khớp bộ lọc này.</div>
              ) : (
                sections.map((sec) => (
                  <section key={sec.key} className="land-wiki-section">
                    <div className="land-wiki-zone" style={{ borderColor: sec.color }}>
                      <span className="land-swatch" style={{ background: sec.color }} />
                      <span className="land-wiki-zone-title">{sec.title}</span>
                      <span className="land-wiki-zone-count">{sec.indices.length}</span>
                    </div>
                    <div className="land-wiki-rows">
                      {sec.indices.map((i) => {
                        const t = BOARD[i];
                        const ts = game.tiles[i];
                        const owner = ownerOf(i);
                        const buyable = isBuyable(t);
                        const swatch = t.group ? GROUP_META[t.group].color : sec.color;
                        const garrison = squadsTotal(ts.garrison);
                        return (
                          <button
                            key={i}
                            type="button"
                            className="land-wiki-row"
                            onClick={() => setSelected(i)}
                            title={`Xem chi tiết ${t.name}`}
                          >
                            <span className="land-swatch" style={{ background: swatch }} aria-hidden="true">
                              {ICON[t.kind]}
                            </span>
                            <span className="land-wiki-row-name">{t.name}</span>
                            <span className="land-wiki-row-price">
                              {buyable ? `◈ ${t.price ?? 0}` : t.kind === "tax" ? `Thuế ◈ ${t.taxAmount ?? 0}` : "—"}
                            </span>
                            <span className="land-wiki-row-rent">
                              {buyable
                                ? owner
                                  ? `Thuê ◈ ${rentOf(game, i)}`
                                  : t.rents
                                    ? `Thuê gốc ◈ ${t.rents[0]}`
                                    : t.kind === "railroad"
                                      ? "◈ 25–200"
                                      : "×4 / ×10"
                                : ""}
                            </span>
                            <span className="land-wiki-row-owner">
                              {owner ? (
                                <span className="land-owner-pill">
                                  <i className="land-owner-dot" style={{ background: owner.color }} />
                                  {owner.name}
                                </span>
                              ) : buyable ? (
                                <span className="land-owner-pill empty">Trống</span>
                              ) : (
                                <span className="land-owner-pill special">Đặc biệt</span>
                              )}
                            </span>
                            <span className="land-wiki-row-tags">
                              {ts.houses > 0 && (
                                <span className="land-tag">
                                  {ts.houses >= 5 ? "🏰" : `🏠${ts.houses}`}
                                </span>
                              )}
                              {garrison > 0 && <span className="land-tag">⚔{garrison}</span>}
                              {ts.protectedRounds > 0 && <span className="land-tag">🛡{ts.protectedRounds}</span>}
                              {ts.mortgaged && <span className="land-tag mortgage">Thế chấp</span>}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                ))
              )}
            </div>

            <div className="btn-row land-modal-footer">
              <button type="button" className="primary" onClick={close}>
                Đóng
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
