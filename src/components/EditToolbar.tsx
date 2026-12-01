import { useProject } from '../store/project';
import { useView } from '../store/view';
import { GRID_OPTIONS, type GridId } from '../lib/types';
import { IconButton, Icon, Label } from './ui';

export function EditToolbar() {
  const { grid, swing, quantStrength, quantLengths, quantized, selection } = useProject();
  const st = useProject.getState();
  const { pxPerBeat, rowH, follow } = useView();
  const v = useView.getState();
  const noteCount = useProject((s) => s.notes.length);

  return (
    <div className="flex items-center gap-3 flex-wrap px-4 py-1.5 border-y border-line bg-panel/80">
      <div className="flex items-center gap-1.5">
        <Label>Grid / snap</Label>
        <select value={grid} onChange={(e) => st.setGrid(e.target.value as GridId)} className="h-7 bg-black/40 border border-line rounded-md px-1.5 text-[12px] outline-none" aria-label="Grid resolution" data-testid="grid">
          {GRID_OPTIONS.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
        </select>
      </div>
      <div className="flex items-center gap-1.5">
        <Label>Swing</Label>
        <input type="range" min={0} max={100} value={swing} onChange={(e) => st.setSwing(+e.target.value)} className="w-20 accent-[#ff4d5e]" aria-label="Swing" />
        <span className="text-[11px] text-muted tabular-nums w-8">{swing}%</span>
      </div>
      <div className="flex items-center gap-1.5">
        <Label>Strength</Label>
        <input type="range" min={0} max={100} value={quantStrength} onChange={(e) => st.setQuantStrength(+e.target.value)} className="w-20 accent-[#ff4d5e]" aria-label="Quantise strength" />
        <span className="text-[11px] text-muted tabular-nums w-8">{quantStrength}%</span>
      </div>
      <label className="flex items-center gap-1.5 text-[11px] text-muted cursor-pointer">
        <input type="checkbox" checked={quantLengths} onChange={(e) => st.setQuantLengths(e.target.checked)} className="accent-[#ff4d5e]" /> lengths
      </label>
      <IconButton onClick={() => st.quantize(selection.size > 0)} disabled={grid === 'off' || !noteCount} title="Quantise to the grid (from the original timing)" data-testid="quantize">
        Quantise{selection.size ? ' selection' : ''}
      </IconButton>
      <IconButton onClick={() => st.revertQuantize()} disabled={!quantized} title="Restore the as-played timing" data-testid="revert">Revert to original</IconButton>
      <IconButton onClick={() => st.deleteSelected()} disabled={!selection.size} title="Delete selected notes (Del)">Delete</IconButton>
      <span className="text-[11px] text-muted tabular-nums">{selection.size ? `${selection.size} selected · ` : ''}{noteCount} notes</span>

      <div className="flex-1" />
      <label className="flex items-center gap-1.5 text-[11px] text-muted cursor-pointer">
        <input type="checkbox" checked={follow} onChange={(e) => v.setFollow(e.target.checked)} className="accent-[#ff4d5e]" /> Auto-scroll
      </label>
      <div className="flex items-center gap-1" aria-label="Horizontal zoom">
        <Label>Time</Label>
        <IconButton className="!h-7 !min-w-7" onClick={() => v.setZoomX(pxPerBeat / 1.3)} aria-label="Zoom out time">{Icon.minus}</IconButton>
        <IconButton className="!h-7 !min-w-7" onClick={() => v.setZoomX(pxPerBeat * 1.3)} aria-label="Zoom in time">{Icon.plus}</IconButton>
      </div>
      <div className="flex items-center gap-1" aria-label="Vertical zoom">
        <Label>Pitch</Label>
        <IconButton className="!h-7 !min-w-7" onClick={() => v.setZoomY(rowH / 1.2)} aria-label="Zoom out pitch">{Icon.minus}</IconButton>
        <IconButton className="!h-7 !min-w-7" onClick={() => v.setZoomY(rowH * 1.2)} aria-label="Zoom in pitch">{Icon.plus}</IconButton>
      </div>
    </div>
  );
}
