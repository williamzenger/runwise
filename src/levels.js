// Tile span and thinning distances use OSM integer coordinates (1e-7 degree).
export const levels = [
  { step: 80000000, min: 5, spacing: 130000 },
  { step: 20000000, min: 4, spacing: 26000 },
  { step: 5000000, min: 3, spacing: 4500 },
  { step: 1000000, min: 2, spacing: 400 },
  { step: 500000, min: 0, spacing: 0 },
];
