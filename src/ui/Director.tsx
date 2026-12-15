// Người dẫn chuyện (Game Master): băng sự kiện thế giới dưới thanh lượt và lời dẫn chuyện mờ dần phía dưới giữa màn hình.
import { useEffect, useState } from "react";
import { useStore } from "../store";
import { WORLD_EVENT_META } from "../game/worldEvents";
import type { WorldEventId } from "../game/types";
import { S, WORLD_ICON } from "./strings";

/** Thời gian băng sự kiện trượt ra (ms) sau khi sự kiện kết thúc */
const WORLD_LEAVE_MS = 600;
/** Thời gian lời dẫn chuyện hiển thị (ms), khớp với animation CSS narrator-fade */
const NARRATOR_MS = 5000;

interface ActiveWorld {
  id: WorldEventId;
  roundsLeft: number;
}

/** Băng vàng dưới thanh lượt khi có sự kiện thế giới; trượt vào khi bắt đầu, trượt ra khi kết thúc */
export function WorldEventBanner() {
  const we = useStore((s) => s.game?.worldEvent ?? null);
  const [shown, setShown] = useState<ActiveWorld | null>(we);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    if (we) {
      setShown(we);
      setLeaving(false);
      return;
    }
    if (!shown) return;
    setLeaving(true);
    const t = window.setTimeout(() => {
      setShown(null);
      setLeaving(false);
    }, WORLD_LEAVE_MS);
    return () => window.clearTimeout(t);
    // `shown` is read only to know whether there is something to remove
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [we]);

  if (!shown) return null;
  const meta = WORLD_EVENT_META[shown.id];
  return (
    <div
      className={"world-banner" + (leaving ? " leaving" : "")}
      title={`${meta.label}: ${meta.desc}`}
      role="status"
      aria-live="polite"
    >
      <span className="world-banner-icon" aria-hidden="true">
        {WORLD_ICON[shown.id]}
      </span>
      <span>
        {S.world.banner}: <b>{meta.label}</b>
      </span>
      <span className="world-banner-left">{S.world.roundsLeft(shown.roundsLeft)}</span>
    </div>
  );
}

/** Lời dẫn chuyện (sự kiện `narrate`) hiện ở giữa phía dưới, mờ dần sau NARRATOR_MS */
export function NarratorCaption() {
  const game = useStore((s) => s.game);
  const seq = game?.eventSeq ?? 0;
  const [line, setLine] = useState<{ id: number; text: string } | null>(null);

  // Mỗi lô sự kiện mới: lấy dòng narrate cuối cùng (nếu có)
  useEffect(() => {
    if (!game) return;
    let text: string | null = null;
    for (const e of game.events) if (e.type === "narrate") text = e.text;
    if (text !== null) setLine({ id: seq, text });
    // only a new event batch (seq) can carry a new narrator line
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seq]);

  // Tự tắt sau NARRATOR_MS; mỗi dòng mới có object mới nên đồng hồ chạy lại
  useEffect(() => {
    if (!line) return;
    const t = window.setTimeout(() => setLine(null), NARRATOR_MS);
    return () => window.clearTimeout(t);
  }, [line]);

  if (!line) return null;
  return (
    <div key={line.id} className="narrator-caption" role="status" aria-live="polite">
      {line.text}
    </div>
  );
}
