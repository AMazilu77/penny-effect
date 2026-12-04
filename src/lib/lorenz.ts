// The Lorenz system, sampled once into a flat array of points.
// Used by the animated background (src/components/brand/LorenzBackground.tsx).
//
//   dx/dt = σ(y − x)    dy/dt = x(ρ − z) − y    dz/dt = xy − βz
//
// Points are evenly spaced in *time*, not distance, so when the trajectory
// swings fast around the outer loops the points spread out. An animation
// that advances a fixed number of points per second therefore speeds up on
// the outer loops and slows near the centers, like the real system.

export type LorenzOptions = {
  sigma?: number;
  rho?: number;
  beta?: number;
  dt?: number;
  /** Number of points to keep. */
  count?: number;
  /** Points to skip at the start while the path settles onto the attractor. */
  warmup?: number;
};

/** Returns [x0, y0, z0, x1, y1, z1, ...], integrated with 4th-order Runge–Kutta. */
export function lorenzPoints({
  sigma = 10,
  rho = 28,
  beta = 8 / 3,
  dt = 0.005,
  count = 9000,
  warmup = 500,
}: LorenzOptions = {}): Float32Array {
  const out = new Float32Array(count * 3);
  let x = 0.1;
  let y = 0;
  let z = 0;

  const f = (px: number, py: number, pz: number): [number, number, number] => [
    sigma * (py - px),
    px * (rho - pz) - py,
    px * py - beta * pz,
  ];

  for (let i = 0; i < warmup + count; i++) {
    const [k1x, k1y, k1z] = f(x, y, z);
    const [k2x, k2y, k2z] = f(x + (dt / 2) * k1x, y + (dt / 2) * k1y, z + (dt / 2) * k1z);
    const [k3x, k3y, k3z] = f(x + (dt / 2) * k2x, y + (dt / 2) * k2y, z + (dt / 2) * k2z);
    const [k4x, k4y, k4z] = f(x + dt * k3x, y + dt * k3y, z + dt * k3z);
    x += (dt / 6) * (k1x + 2 * k2x + 2 * k3x + k4x);
    y += (dt / 6) * (k1y + 2 * k2y + 2 * k3y + k4y);
    z += (dt / 6) * (k1z + 2 * k2z + 2 * k3z + k4z);
    if (i >= warmup) {
      const j = (i - warmup) * 3;
      out[j] = x;
      out[j + 1] = y;
      out[j + 2] = z;
    }
  }
  return out;
}
