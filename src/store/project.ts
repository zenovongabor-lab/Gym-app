import { create } from 'zustand';
import { GRID_BEATS, type GridId, type Note, type TimeSignature } from '../lib/types';

interface Snapshot { notes: Note[]; bpm: number; }

export interface ProjectState {
  notes: Note[];
  bpm: number;
  timeSig: TimeSignature;
  grid: GridId;
  swing: number; // 0..100
  quantStrength: number; // 0..100
  quantLengths: boolean;
  quantized: boolean;
  selection: Set<number>;
  past: Snapshot[];
  future: Snapshot[];
  /** snapshot waiting to be committed to history on the first real change of a gesture */
  pending: Snapshot | null;
  nextId: number;
  revision: number;

  // history
  checkpoint(): void;
  beginEdit(): void;
  endEdit(): void;
  undo(): void;
  redo(): void;
  // notes
  addNote(n: Omit<Note, 'id' | 'rawStart' | 'rawDuration'> & Partial<Pick<Note, 'rawStart' | 'rawDuration'>>): number;
  addNotes(list: Omit<Note, 'id'>[]): void;
  /** mutate notes in place for an interactive gesture (call beginEdit first). */
  mutate(fn: (notes: Note[]) => Note[]): void;
  deleteSelected(): void;
  setSelection(ids: Iterable<number>): void;
  selectAll(): void;
  clear(): void;
  // timing
  setBpm(bpm: number): void;
  /** Change tempo but keep every note at its real-time position. */
  retimeToBpm(bpm: number): void;
  setTimeSig(ts: TimeSignature): void;
  setGrid(g: GridId): void;
  setSwing(v: number): void;
  setQuantStrength(v: number): void;
  setQuantLengths(v: boolean): void;
  quantize(onlySelection?: boolean): void;
  revertQuantize(): void;
  load(p: { notes: Note[]; bpm: number; timeSig: TimeSignature }): void;
}

const MAX_HISTORY = 100;
const clone = (n: Note[]) => n.map((x) => ({ ...x }));

export function snapBeat(beat: number, grid: GridId, swing = 0): number {
  const g = GRID_BEATS[grid];
  if (!g) return beat;
  const i = Math.round(beat / g);
  const swung = i % 2 !== 0 ? (swing / 100) * (g / 3) : 0;
  return i * g + swung;
}

export const useProject = create<ProjectState>((set, get) => {
  const commit = (snap: Snapshot) => set((s) => ({ past: [...s.past, snap].slice(-MAX_HISTORY), future: [], pending: null }));
  const snap = (): Snapshot => ({ notes: clone(get().notes), bpm: get().bpm });
  return {
    notes: [], bpm: 120, timeSig: { beats: 4, unit: 4 }, grid: '1/16', swing: 0, quantStrength: 100, quantLengths: false,
    quantized: false, selection: new Set(), past: [], future: [], pending: null, nextId: 1, revision: 0,

    checkpoint: () => commit(snap()),
    beginEdit: () => set({ pending: snap() }),
    endEdit: () => set({ pending: null }),
    undo: () => {
      const { past } = get();
      if (!past.length) return;
      const prev = past[past.length - 1];
      set((s) => ({ past: s.past.slice(0, -1), future: [...s.future, snap()], notes: prev.notes, bpm: prev.bpm, selection: new Set(), revision: s.revision + 1 }));
    },
    redo: () => {
      const { future } = get();
      if (!future.length) return;
      const nxt = future[future.length - 1];
      set((s) => ({ future: s.future.slice(0, -1), past: [...s.past, snap()], notes: nxt.notes, bpm: nxt.bpm, selection: new Set(), revision: s.revision + 1 }));
    },

    addNote: (n) => {
      const id = get().nextId;
      const note: Note = { ...n, id, rawStart: n.rawStart ?? n.start, rawDuration: n.rawDuration ?? n.duration };
      set((s) => ({ notes: [...s.notes, note], nextId: id + 1, revision: s.revision + 1 }));
      return id;
    },
    addNotes: (list) => set((s) => {
      let id = s.nextId;
      const added = list.map((n) => ({ ...n, id: id++ }));
      return { notes: [...s.notes, ...added], nextId: id, revision: s.revision + 1, quantized: false };
    }),
    mutate: (fn) => {
      const { pending } = get();
      if (pending) commit(pending);
      set((s) => ({ notes: fn(s.notes), revision: s.revision + 1 }));
    },
    deleteSelected: () => {
      const { selection, notes } = get();
      if (!selection.size) return;
      commit(snap());
      set({ notes: notes.filter((n) => !selection.has(n.id)), selection: new Set(), revision: get().revision + 1 });
    },
    setSelection: (ids) => set({ selection: new Set(ids) }),
    selectAll: () => set((s) => ({ selection: new Set(s.notes.map((n) => n.id)) })),
    clear: () => {
      if (!get().notes.length) return;
      commit(snap());
      set((s) => ({ notes: [], selection: new Set(), quantized: false, revision: s.revision + 1 }));
    },

    setBpm: (bpm) => set({ bpm: Math.max(20, Math.min(300, bpm)) }),
    retimeToBpm: (bpm) => {
      const b = Math.max(20, Math.min(300, bpm));
      const k = b / get().bpm;
      commit(snap());
      set((s) => ({
        bpm: b, revision: s.revision + 1,
        notes: s.notes.map((n) => ({ ...n, start: n.start * k, duration: n.duration * k, rawStart: n.rawStart * k, rawDuration: n.rawDuration * k })),
      }));
    },
    setTimeSig: (timeSig) => set({ timeSig }),
    setGrid: (grid) => set({ grid }),
    setSwing: (swing) => set({ swing }),
    setQuantStrength: (quantStrength) => set({ quantStrength }),
    setQuantLengths: (quantLengths) => set({ quantLengths }),

    quantize: (onlySelection = false) => {
      const { grid, swing, quantStrength, quantLengths, selection } = get();
      const g = GRID_BEATS[grid];
      if (!g) return;
      commit(snap());
      const k = quantStrength / 100;
      set((s) => ({
        quantized: true, revision: s.revision + 1,
        notes: s.notes.map((n) => {
          if (onlySelection && selection.size && !selection.has(n.id)) return n;
          // always quantise from the preserved original timing so repeated runs never compound
          const target = snapBeat(n.rawStart, grid, swing);
          const start = n.rawStart + (target - n.rawStart) * k;
          let duration = n.rawDuration;
          if (quantLengths) {
            const end = snapBeat(n.rawStart + n.rawDuration, grid, swing);
            duration = Math.max(g, n.rawDuration + (Math.max(end - target, g) - n.rawDuration) * k);
          }
          return { ...n, start, duration };
        }),
      }));
    },
    revertQuantize: () => {
      commit(snap());
      set((s) => ({ quantized: false, revision: s.revision + 1, notes: s.notes.map((n) => ({ ...n, start: n.rawStart, duration: n.rawDuration })) }));
    },
    load: ({ notes, bpm, timeSig }) => set((s) => ({
      notes, bpm, timeSig, past: [], future: [], pending: null, selection: new Set(), quantized: false,
      nextId: notes.reduce((m, n) => Math.max(m, n.id), 0) + 1, revision: s.revision + 1,
    })),
  };
});

/** Notes that currently overlap time `beat`. */
export function notesAt(notes: Note[], beat: number): Note[] {
  return notes.filter((n) => n.start <= beat && beat < n.start + n.duration);
}
