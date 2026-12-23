/** Shapes of the floating rail and the tabbed panel, ported from the design system and generalised to any number of items. */
const ARC = 0.5523; // Bézier constant for a quarter circle
const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max);

export type Viewport = { w: number; h: number; phone: boolean };
export type Rail = {
  /** true on phones, where the rail is a bar along the bottom */
  flat: boolean;
  length: number;
  width: number;
  x: number;
  y: number;
  /** how far the bump swells */
  amp: number;
  half: number;
  /** centre of every button along the rail; the last one is the theme switch */
  centers: number[];
};

export function railGeometry({ w, h, phone }: Viewport, sections: number): Rail {
  if (phone) {
    const length = Math.min(w - 24, 440);
    const step = (length - 88) / sections;
    const centers = Array.from({ length: sections + 1 }, (_, i) => length - (44 + step * i));
    return {
      flat: true,
      length,
      width: 60,
      x: (w - length) / 2,
      y: h - 60 - 14,
      amp: 14,
      half: Math.min(44, step * 0.8),
      centers,
    };
  }
  const step = Math.min(64, (h - 200) / (sections + 1));
  const centers = Array.from({ length: sections }, (_, i) => 76 + step * i);
  centers.push((centers.at(-1) ?? 76) + Math.min(58, step));
  const length = (centers.at(-1) ?? 0) + 34;
  return {
    flat: false,
    length,
    width: 64,
    x: w - 26 - 64,
    y: Math.max(12, (h - length) / 2),
    amp: 18,
    half: 50,
    centers,
  };
}

export function railPath({ length, width, amp, half, flat }: Rail, center: number, swell: number): string {
  const r = width / 2;
  const p = (along: number, across: number) => (flat ? `${along} ${width - across}` : `${width - across} ${along}`);
  const from = clamp(center - half, r, length - r);
  const to = clamp(center + half, r, length - r);
  const peak = width + amp * swell;
  return [
    `M${p(r, 0)}`,
    `C${p(r - r * ARC, 0)} ${p(0, r - r * ARC)} ${p(0, r)}`,
    `C${p(0, r + r * ARC)} ${p(r - r * ARC, width)} ${p(r, width)}`,
    `L${p(from, width)}`,
    `C${p(from + (center - from) * 0.5, width)} ${p(center - (center - from) * 0.62, peak)} ${p(center, peak)}`,
    `C${p(center + (to - center) * 0.62, peak)} ${p(to - (to - center) * 0.5, width)} ${p(to, width)}`,
    `L${p(length - r, width)}`,
    `C${p(length - r + r * ARC, width)} ${p(length, r + r * ARC)} ${p(length, r)}`,
    `C${p(length, r - r * ARC)} ${p(length - r + r * ARC, 0)} ${p(length - r, 0)}`,
    "Z",
  ].join("");
}

type Panel = { w: number; h: number; tab: number; drop: number; center: number; dent: number };

export function panelPath({ w, h, tab, drop, center, dent }: Panel): string {
  const r = 20;
  const half = 62;
  if (w < 50 || h < 50) return "";
  const t = clamp(tab, r + 26, w - r - 26);
  const below = clamp(center + half, r, h - r);
  const above = clamp(center - half, r, h - r);
  return [
    `M${r} 0`,
    `L${t - 26} 0`,
    `C${t + 4} 0 ${t - 4} ${drop} ${t + 26} ${drop}`,
    `L${w - r} ${drop}`,
    `Q${w} ${drop} ${w} ${drop + r}`,
    `L${w} ${h - r}`,
    `Q${w} ${h} ${w - r} ${h}`,
    `L${r} ${h}`,
    `Q0 ${h} 0 ${h - r}`,
    `L0 ${below}`,
    `C0 ${center + half * 0.5} ${dent} ${center + half * 0.55} ${dent} ${center}`,
    `C${dent} ${center - half * 0.55} 0 ${center - half * 0.5} 0 ${above}`,
    `L0 ${r}`,
    `Q0 0 ${r} 0`,
    "Z",
  ].join("");
}

/** Sign-in card → circle → dot → rail, and back. */
export function morphFrames(view: Viewport, sections: number, cardHeight: number) {
  const rail = railGeometry(view, sections);
  const w = Math.min(348, view.w - 32);
  const railW = rail.flat ? rail.length : rail.width;
  const railH = rail.flat ? rail.width : rail.length;
  return {
    card: {
      x: (view.w - w) / 2,
      y: Math.max(12, (view.h - cardHeight) / 2),
      width: w,
      height: cardHeight,
      borderRadius: "20px",
    },
    circle: { x: (view.w - 104) / 2, y: (view.h - 104) / 2, width: 104, height: 104, borderRadius: "52px" },
    dot: {
      x: rail.x + railW / 2 - rail.width / 2,
      y: rail.y + railH / 2 - rail.width / 2,
      width: rail.width,
      height: rail.width,
      borderRadius: `${rail.width / 2}px`,
    },
    rail: { x: rail.x, y: rail.y, width: railW, height: railH, borderRadius: `${rail.width / 2}px` },
  };
}
