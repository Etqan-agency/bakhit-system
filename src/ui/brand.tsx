/** The paths live in public/brand.svg, so the 28 KB of outlines is cached once and never shipped as JavaScript. */
export function Logo({ width = 150, white }: { width?: number; white?: boolean }) {
  return (
    <svg
      className={`logo ${white ? "white" : ""}`}
      style={{ width }}
      viewBox="0 0 684.41 227.03"
      role="img"
      aria-label="عبدالله بخيت"
    >
      <use className="m" href="/brand.svg#mark" />
      <use className="w" href="/brand.svg#text" />
    </svg>
  );
}

export const Ribbons = () => (
  <div className="ribbons" aria-hidden>
    <svg viewBox="0 0 292.38 221.19" aria-hidden>
      <use href="/brand.svg#ribbon" />
    </svg>
  </div>
);
