'use client';

import { capabilityRunners, splitSongContract as contract } from '../../lib/capabilities';

import { useEffect, useRef, useState } from 'react';

const [input] = contract.inputs;
type Tracks = { vocals: string; instrumental: string };
export default function SplitSong() {
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState('');
  const [error, setError] = useState('');
  const [tracks, setTracks] = useState<Tracks>();
  const [stem, setStem] = useState<keyof Tracks>('vocals');
  const [playing, setPlaying] = useState(false);
  const active = useRef<AbortController | null>(null);
  const urls = useRef<Tracks | null>(null);
  const player = useRef<HTMLAudioElement>(null);
  const seek = useRef<number | null>(null);

  function clearTracks() {
    player.current?.pause();
    if (urls.current) Object.values(urls.current).forEach(url => URL.revokeObjectURL(url));
    urls.current = null;
    seek.current = null;
  }

  useEffect(() => () => {
    active.current?.abort();
    clearTracks();
  }, []);

  async function split() {
    if (!file || busy) return;
    clearTracks();
    setTracks(undefined);
    setPlaying(false);
    setError('');
    setBusy(true);
    setStage(contract.states.working);
    setProgress(0);
    const job = new AbortController();
    active.current = job;
    try {
      const result = await capabilityRunners[contract.id]({ [input.id]: file }, {
        params: contract.params,
        signal: job.signal,
        onProgress(percent, currentStage) {
          setProgress(percent);
          setStage(currentStage);
        },
      });
      if (job.signal.aborted) return;
      const vocals = result.files?.vocals;
      const instrumental = result.files?.instrumental;
      if (result.status !== 'success' || !vocals || !instrumental) {
        setError(result.message || contract.states.error);
        return;
      }
      const next = { vocals: URL.createObjectURL(vocals), instrumental: URL.createObjectURL(instrumental) };
      urls.current = next;
      setStem('vocals');
      setTracks(next);
    } catch {
      if (!job.signal.aborted) setError('This device could not prepare the song. Try a shorter MP3 or WAV.');
    } finally {
      if (!job.signal.aborted) {
        active.current = null;
        setBusy(false);
      }
    }
  }

  return <section id={contract.id} className="split-song" data-tool-id={contract.id} data-capability={contract.id} data-operation={contract.operation} aria-label={contract.title}>
    <form onSubmit={event => { event.preventDefault(); void split(); }}>
      <label htmlFor="split-song-file">{input.label}</label>
      <div className="split-controls">
        <input id="split-song-file" type="file" name={input.id} data-tool-input={input.id} required={input.required} accept={input.accept.join(',')} disabled={busy} onChange={event => {
          clearTracks();
          setTracks(undefined);
          setError('');
          setFile(event.target.files?.[0]);
        }} />
        <button type="submit" data-tool-submit data-tool-primary disabled={!file || busy}>{busy ? 'Splitting…' : contract.title}</button>
      </div>
      <p className="split-hint">MP3 or WAV. The first split downloads the model; your song stays on this device.</p>
    </form>
    {busy && <div className="split-progress" data-tool-output data-state="working"><p role="status">{stage}</p><progress aria-label="Separation progress" max={100} value={progress} /></div>}
    {error && <p role="alert" data-tool-output={!tracks ? true : undefined} data-state={!tracks ? "error" : undefined}>{error}</p>}
    {tracks && <div className="split-result" data-tool-output data-state="success">
      <div className="split-controls" role="group" aria-label="Preview track">
        {(['vocals', 'instrumental'] as const).map(key => <button key={key} type="button" aria-pressed={stem === key} onClick={() => {
          if (stem === key) return;
          seek.current = player.current?.currentTime ?? 0;
          player.current?.pause();
          setStem(key);
        }}>{key === 'vocals' ? 'Vocals' : 'Instrumental'}</button>)}
        <button type="button" onClick={() => {
          const audio = player.current;
          if (!audio) return;
          if (!audio.paused) audio.pause();
          else void audio.play().catch(() => setError('Playback could not start. You can still download the tracks.'));
        }}>{playing ? 'Pause' : 'Play'}</button>
      </div>
      <audio ref={player} src={tracks[stem]} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} onLoadedMetadata={event => {
        if (seek.current !== null) {
          event.currentTarget.currentTime = Math.min(seek.current, event.currentTarget.duration);
          seek.current = null;
        }
      }} />
      <div className="split-controls">
        <a href={tracks.vocals} download={contract.outputs[0].downloadName}>{contract.outputs[0].label}</a>
        <a href={tracks.instrumental} download={contract.outputs[1].downloadName}>{contract.outputs[1].label}</a>
      </div>
    </div>}
  </section>;
}
