// Draws one frame of the animated Lorenz background onto a 2D canvas.
// No React here, so the same code runs in the app and in a plain HTML preview.
//
// The picture has two layers:
//   1. the whole attractor as a faint line that slowly "breathes" (alpha rises and falls)
//   2. a few pulses of "energy": short glowing comets that travel along the path
// The attractor also sways slowly around its vertical axis, which gives it depth.

export const LORENZ_BG = {
  /** Faint base line: alpha at rest, and how far it breathes up and down. */
  baseAlpha: 0.11,
  breatheAmount: 0.035,
  breathePeriodSec: 7,
  /** Brightest point of a pulse (its head). */
  pulseAlpha: 0.5,
  pulseCount: 6,
  /** Length of each pulse's tail, in trajectory points. */
  pulseTail: 260,
  /** How many trajectory points a pulse advances per second. */
  pulseSpeed: 95,
  /**
   * The attractor sways back and forth around its most open view (both
   * wings side by side, like the logo). A full turn would spend long
   * stretches edge-on, where the wings stack into a thin "V".
   */
  swayPeriodSec: 70,
  swayRadians: 0.4,
  /**
   * Size, as a share of the viewport height. On narrow screens it is capped
   * so the wings run only a little past the edges instead of filling the screen.
   */
  fill: 1.0,
} as const;

export type RenderState = {
  points: Float32Array; // [x, y, z, ...] from lorenzPoints()
  projected: Float32Array; // scratch buffer, length = points.length / 3 * 2
  rgb: [number, number, number];
};

export function createRenderState(points: Float32Array, color: string): RenderState {
  return {
    points,
    projected: new Float32Array((points.length / 3) * 2),
    rgb: parseColor(color),
  };
}

/** Accepts #rgb, #rrggbb or rgb(r, g, b). Falls back to the brand green. */
export function parseColor(input: string): [number, number, number] {
  const s = input.trim();
  const hex = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].split("").map((c) => c + c).join("") : hex[1];
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  const rgb = s.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  return [27, 107, 60];
}

/**
 * Draws the frame at time `t` (seconds). `width`/`height` are CSS pixels;
 * the caller has already scaled the context for devicePixelRatio.
 */
export function drawLorenzFrame(
  ctx: CanvasRenderingContext2D,
  state: RenderState,
  width: number,
  height: number,
  t: number,
) {
  const { points, projected, rgb } = state;
  const n = points.length / 3;
  const cfg = LORENZ_BG;
  const color = (a: number) => `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${a.toFixed(3)})`;

  // Project to 2D: turn around the vertical (z) axis, then look at it side on.
  // The attractor spans about x,y ∈ [-27, 27] and z ∈ [0, 50]. Its wings
  // circle (±8.5, ±8.5), so they sit furthest apart when seen from -45°.
  const angle = -Math.PI / 4 + cfg.swayRadians * Math.sin((t / cfg.swayPeriodSec) * Math.PI * 2);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const scale = Math.min(height / 54, (width / 58) * 1.6) * cfg.fill;
  const cx = width / 2;
  const cy = height / 2;
  for (let i = 0; i < n; i++) {
    const x = points[i * 3];
    const y = points[i * 3 + 1];
    const z = points[i * 3 + 2];
    projected[i * 2] = cx + (x * cos - y * sin) * scale;
    projected[i * 2 + 1] = cy - (z - 25) * scale;
  }

  ctx.clearRect(0, 0, width, height);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Layer 1: the whole path, breathing.
  const breathe = Math.sin((t / cfg.breathePeriodSec) * Math.PI * 2);
  ctx.strokeStyle = color(cfg.baseAlpha + cfg.breatheAmount * breathe);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(projected[0], projected[1]);
  for (let i = 1; i < n; i++) ctx.lineTo(projected[i * 2], projected[i * 2 + 1]);
  ctx.stroke();

  // Layer 2: pulses. Each tail is drawn in chunks that get brighter and
  // thicker toward the head. The trajectory doesn't close on itself, so a
  // tail that crosses the end of the array starts a new sub-path.
  const chunks = 16;
  const chunkLen = cfg.pulseTail / chunks;
  for (let p = 0; p < cfg.pulseCount; p++) {
    const head = Math.floor(t * cfg.pulseSpeed + (p * n) / cfg.pulseCount);
    // Each pulse also swells and fades a little on its own rhythm.
    const swell = 0.75 + 0.25 * Math.sin(t * 1.3 + p * 1.7);
    for (let c = 0; c < chunks; c++) {
      const k = (c + 1) / chunks; // 0 → tail end, 1 → head
      ctx.strokeStyle = color(cfg.pulseAlpha * swell * k * k);
      ctx.lineWidth = 1 + 1.6 * k;
      ctx.beginPath();
      const start = head - cfg.pulseTail + Math.floor(c * chunkLen);
      const end = head - cfg.pulseTail + Math.floor((c + 1) * chunkLen);
      for (let j = start; j <= end; j++) {
        const i = ((j % n) + n) % n;
        if (j === start || i === 0) ctx.moveTo(projected[i * 2], projected[i * 2 + 1]);
        else ctx.lineTo(projected[i * 2], projected[i * 2 + 1]);
      }
      ctx.stroke();
    }

    // A soft glow at the head.
    const hi = ((head % n) + n) % n;
    const hx = projected[hi * 2];
    const hy = projected[hi * 2 + 1];
    const glow = ctx.createRadialGradient(hx, hy, 0, hx, hy, 9);
    glow.addColorStop(0, color(cfg.pulseAlpha * swell * 0.7));
    glow.addColorStop(1, color(0));
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(hx, hy, 9, 0, Math.PI * 2);
    ctx.fill();
  }
}
