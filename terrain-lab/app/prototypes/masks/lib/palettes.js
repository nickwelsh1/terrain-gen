// Per-layer height palettes: [position 0..1 in the LAYER's own height, hex].
// Colours are written straight to the canvas (no colour-space conversion), matching
// the main app's colour ramps.

export const PALETTES = {
  'Grey ramp': [[0, '#101010'], [1, '#f2f2f2']],
  'Alpine rock': [[0, '#2a2623'], [0.5, '#544d46'], [1, '#8a8176']],
  'Scree / talus': [[0, '#7d6a50'], [0.55, '#a98f68'], [1, '#cdb48a']],
  'Snow': [[0, '#e3edf8'], [1, '#ffffff']],
  'Alpine turf': [[0, '#2d4a29'], [0.5, '#4f7b3a'], [1, '#93ab5c']],
  'Forest': [[0, '#16301a'], [0.6, '#27502a'], [1, '#3f7234']],
  'Sand': [[0, '#b58a4e'], [0.5, '#dcb779'], [1, '#f3dfa8']],
  'Valley sediment': [[0, '#6f6040'], [1, '#a8966a']],
  'Volcanic ash': [[0, '#1d1b1c'], [0.6, '#3b3737'], [1, '#6a6360']],
};

export function hexToRgb(hex) {
  const h = hex.replace('#', '');
  return [
    parseInt(h.slice(0, 2), 16) / 255,
    parseInt(h.slice(2, 4), 16) / 255,
    parseInt(h.slice(4, 6), 16) / 255,
  ];
}

export function paletteStops(name) {
  const stops = PALETTES[name] ?? PALETTES['Grey ramp'];
  return stops.slice(0, 4).map(([pos, hex]) => ({ pos, rgb: hexToRgb(hex) }));
}
