'use client';

import { useEffect, useRef, useState } from 'react';

type Tracks = { vocals: string; instrumental: string };
type Reply = { progress: number; stage: string } | { vocals: ArrayBuffer; instrumental: ArrayBuffer } | { error: string };
const rate = 44100;

export default function SplitSong() {
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState('');
  const [error, setError] = useState('');
  const [tracks, setTracks] = useState<Tracks>();
  const [stem, setStem] = useState<keyof Tracks>('vocals');
  const [playing, setPlaying] = useState(false);
  const active = useRef<Worker | null>(null);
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
    active.current?.terminate();
    clearTracks();
  }, []);

  async function split() {
    if (!file || busy) return;
    clearTracks();
    setTracks(undefined);
    setPlaying(false);
    setError('');
    setBusy(true);
    setStage('Reading your song');
    setProgress(0);
    function fail(message: string) {
      active.current?.terminate();
      active.current = null;
      setBusy(false);
      setError(message);
    }
    try {
      const context = new AudioContext({ sampleRate: rate });
      let decoded: AudioBuffer;
      try {
        decoded = await context.decodeAudioData(await file.arrayBuffer());
      } catch {
        fail('This file could not be read. Choose a playable MP3 or WAV.');
        return;
      } finally {
        await context.close();
      }
      if (!decoded.length) {
        fail('This file does not contain any audio. Choose another MP3 or WAV.');
        return;
      }
      const left = decoded.getChannelData(0).slice();
      const right = decoded.getChannelData(decoded.numberOfChannels > 1 ? 1 : 0).slice();
      const worker = new Worker('/runtime/demucs/split.mjs', { type: 'module' });
      active.current = worker;
      worker.onerror = () => fail('Separation could not start on this device. Try again in an up-to-date browser.');
      worker.onmessage = ({ data }: MessageEvent<Reply>) => {
        if ('error' in data) return fail(data.error);
        if ('progress' in data) {
          setProgress(data.progress);
          setStage(data.stage);
          return;
        }
        const result = {
          vocals: URL.createObjectURL(new Blob([data.vocals], { type: 'audio/wav' })),
          instrumental: URL.createObjectURL(new Blob([data.instrumental], { type: 'audio/wav' })),
        };
        urls.current = result;
        setStem('vocals');
        setTracks(result);
        setBusy(false);
        worker.terminate();
        active.current = null;
      };
      setStage('Loading the separation model');
      worker.postMessage({ left, right, rate }, [left.buffer, right.buffer]);
    } catch {
      fail('This device could not prepare the song. Try a shorter MP3 or WAV.');
    }
  }

  return <section id="split-song" className="split-song" aria-label="Split song">
    <form onSubmit={event => { event.preventDefault(); void split(); }}>
      <label htmlFor="split-song-file">Choose file</label>
      <div className="split-controls">
        <input id="split-song-file" type="file" name="song" accept=".mp3,.wav,audio/mpeg,audio/wav,audio/x-wav" disabled={busy} onChange={event => {
          clearTracks();
          setTracks(undefined);
          setError('');
          setFile(event.target.files?.[0]);
        }} />
        <button type="submit" disabled={!file || busy}>{busy ? 'Splitting…' : 'Split song'}</button>
      </div>
      <p className="split-hint">MP3 or WAV. The first split downloads the model; your song stays on this device.</p>
    </form>
    {busy && <div className="split-progress"><p role="status">{stage}</p><progress aria-label="Separation progress" max={100} value={progress} /></div>}
    {error && <p role="alert">{error}</p>}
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
        <a href={tracks.vocals} download="vocals.wav">Download vocals WAV</a>
        <a href={tracks.instrumental} download="instrumental.wav">Download instrumental WAV</a>
      </div>
    </div>}
  </section>;
}
