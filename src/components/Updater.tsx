import { useEffect, useState } from 'react';
import { persistNow } from '../app/studio';
import { IconButton, Label } from './ui';

type Status = { state: string; version?: string; percent?: number; message?: string };
interface Bridge {
  getInfo(): Promise<{ version: string; packaged: boolean; hasToken: boolean; status: Status }>;
  check(): Promise<void>; install(): Promise<void>; setToken(t: string): Promise<void>;
  onStatus(cb: (s: Status) => void): () => void;
}
const bridge = (): Bridge | undefined => (window as unknown as { chordlabDesktop?: Bridge }).chordlabDesktop;

/** Desktop-only: shows the app version, downloads updates in the background and offers "Restart to update". */
export function Updater() {
  const b = bridge();
  const [info, setInfo] = useState<{ version: string; packaged: boolean; hasToken: boolean } | null>(null);
  const [st, setSt] = useState<Status>({ state: 'idle' });
  const [open, setOpen] = useState(false);
  const [token, setToken] = useState('');

  useEffect(() => {
    if (!b) return;
    void b.getInfo().then((i) => { setInfo(i); setSt(i.status); });
    return b.onStatus(setSt);
  }, [b]);
  if (!b || !info) return null;

  const restart = () => { persistNow(); void b.install(); };
  return (
    <div className="relative flex items-center gap-2">
      {st.state === 'ready' ? (
        <IconButton active onClick={restart} title="Your work is saved automatically and will be here after the restart" data-testid="restart-update">⟳ Restart to update to {st.version}</IconButton>
      ) : st.state === 'downloading' ? (
        <span className="text-[11px] text-muted tabular-nums">Downloading update {st.percent ?? 0}%</span>
      ) : st.state === 'installing' ? (
        <span className="text-[11px] text-accent">Restarting…</span>
      ) : null}
      <IconButton onClick={() => setOpen(!open)} active={open} title="Updates" data-testid="updates">v{info.version}</IconButton>
      {open && (
        <div className="absolute right-0 top-9 z-50 w-[340px] rounded-lg border border-line bg-panel2 shadow-2xl p-4 space-y-3 text-[12px]">
          <div className="flex items-center justify-between"><Label>Updates</Label><span className="text-muted">version {info.version}</span></div>
          <div className="text-muted leading-relaxed">
            {!info.packaged ? 'Development build — updates are disabled.' :
              st.state === 'checking' ? 'Checking for updates…' :
              st.state === 'current' ? 'You have the latest version.' :
              st.state === 'ready' ? `Version ${st.version} is downloaded. Restart to install; your project is kept.` :
              st.state === 'downloading' ? `Downloading ${st.version}… ${st.percent ?? 0}%` :
              st.state === 'error' ? <span className="text-accent">{st.message}</span> :
              'The app checks for updates automatically and downloads them in the background.'}
          </div>
          {info.packaged && <IconButton onClick={() => void b.check()}>Check for updates now</IconButton>}
          {info.packaged && (
            <div className="border-t border-line pt-3 space-y-1.5">
              <Label>Access token (private repository)</Label>
              <div className="text-[11px] text-muted leading-relaxed">
                GitHub ▸ Settings ▸ Developer settings ▸ Fine-grained tokens ▸ this repo only, <b>Contents: read-only</b>. Paste once; it is stored only on this computer.
              </div>
              <div className="flex gap-1.5">
                <input value={token} onChange={(e) => setToken(e.target.value)} placeholder={info.hasToken ? 'token saved ✓ (paste to replace)' : 'github_pat_…'} type="password"
                  className="flex-1 h-8 bg-black/40 border border-line rounded-md px-2 outline-none focus:border-accent/60" />
                <IconButton disabled={!token.trim()} onClick={() => { void b.setToken(token); setToken(''); setInfo({ ...info, hasToken: true }); }}>Save</IconButton>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
