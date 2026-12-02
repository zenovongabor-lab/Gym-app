export interface Note {
  id: number;
  midi: number;
  /** start position in quarter-note beats */
  start: number;
  /** length in quarter-note beats */
  duration: number;
  velocity: number;
  /** original (as-played) timing, preserved so quantisation can be reverted */
  rawStart: number;
  rawDuration: number;
  /** 'voice' = notes found in the separated vocal stem; default = music */
  track?: 'music' | 'voice';
}

export type GridId = 'off' | '1/4' | '1/8' | '1/16' | '1/32';
export const GRID_BEATS: Record<GridId, number> = { off: 0, '1/4': 1, '1/8': 0.5, '1/16': 0.25, '1/32': 0.125 };
export const GRID_OPTIONS: { id: GridId; label: string }[] = [
  { id: 'off', label: 'Off (as played)' },
  { id: '1/4', label: '1/4 note' },
  { id: '1/8', label: '1/8 note' },
  { id: '1/16', label: '1/16 note' },
  { id: '1/32', label: '1/32 note' },
];

export interface TimeSignature { beats: number; unit: number; }
