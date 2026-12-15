// Trang trí dùng chung: góc filigree vàng (SVG nội tuyến) và biểu tượng Chiếc Nhẫn Duy Nhất.

const CORNER_POS = ["tl", "tr", "bl", "br"] as const;

function CornerGlyph() {
  return (
    <>
      <path d="M2 38 V12 Q2 2 12 2 H38" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M7 34 V14 Q7 7 14 7 H34" fill="none" stroke="currentColor" strokeWidth="1" />
      <path
        d="M20 2 C22 6 26 6 26 10 C26 13 22 13 22 10"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
      />
      <path
        d="M2 20 C6 22 6 26 10 26 C13 26 13 22 10 22"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
      />
      <path d="M14 14 L18 18 L14 22 L10 18 Z" fill="none" stroke="currentColor" strokeWidth="1" />
      <circle cx="2.5" cy="2.5" r="2.4" fill="currentColor" />
      <circle cx="18" cy="18" r="1.2" fill="currentColor" />
    </>
  );
}

/** Bốn góc hoa văn vàng; đặt là con đầu tiên trong một phần tử có position: relative */
export function Corners({ size = 34 }: { size?: number }) {
  return (
    <>
      {CORNER_POS.map((p) => (
        <svg
          key={p}
          className={`orn orn-${p}`}
          width={size}
          height={size}
          viewBox="0 0 40 40"
          aria-hidden="true"
        >
          <CornerGlyph />
        </svg>
      ))}
    </>
  );
}

/** Biểu tượng Chiếc Nhẫn Duy Nhất (vàng) */
export function RingIcon({ size = 18, title }: { size?: number; title?: string }) {
  return (
    <svg
      className="ring-icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
    >
      {title && <title>{title}</title>}
      <circle cx="12" cy="14" r="6.5" fill="none" stroke="#f2d27a" strokeWidth="3" />
      <circle cx="12" cy="14" r="6.5" fill="none" stroke="#8a6a22" strokeWidth="0.6" />
      <path d="M9.5 7.5 L12 3 L14.5 7.5 L12 9 Z" fill="#f2d27a" stroke="#8a6a22" strokeWidth="0.6" />
      <path d="M10.5 12 Q11 10.5 12.5 10.6" fill="none" stroke="#fff6d6" strokeWidth="0.9" />
    </svg>
  );
}

/** Vạch chia kiểu chữ rune */
export function RuneDivider() {
  return (
    <div className="rune-divider" aria-hidden="true">
      <span>✦</span>
    </div>
  );
}
