export const C = {
  bg: '#0c0d10',
  panel: '#13151a',
  panel2: '#181b21',
  line: '#232730',
  lineSoft: '#1a1d23',
  text: '#d9dce3',
  muted: '#7b8190',
  accent: '#ff4d5e',
  accentHot: '#ff8a95',
  accentDim: '#8f2733',
  rowWhite: '#14161b',
  rowBlack: '#101216',
  rowC: '#1b1e25',
  keyWhite: '#e9ebf0',
  keyBlack: '#15171c',
  cursor: '#ffd166',
};

/** note colour by velocity (1..127): deep red -> bright coral */
export function noteColor(vel: number, selected = false): string {
  const t = Math.min(1, Math.max(0, vel / 127));
  const r = Math.round(150 + 105 * t), g = Math.round(40 + 45 * t), b = Math.round(60 + 45 * t);
  return selected ? `rgb(${Math.min(255, r + 30)},${Math.min(255, g + 70)},${Math.min(255, b + 60)})` : `rgb(${r},${g},${b})`;
}

/** voice notes (from the separated vocal stem) are blue so they can be told apart from the music */
export function voiceColor(vel: number, selected = false): string {
  const t = Math.min(1, Math.max(0, vel / 127));
  const r = Math.round(40 + 40 * t), g = Math.round(110 + 60 * t), b = Math.round(190 + 60 * t);
  return selected ? `rgb(${Math.min(255, r + 60)},${Math.min(255, g + 60)},${Math.min(255, b + 20)})` : `rgb(${r},${g},${b})`;
}
