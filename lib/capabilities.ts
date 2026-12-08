import type { CapabilityContract, CapabilityRunner } from './capability-runtime';
import { splitSong } from './split-song';

export const splitSongContract = {
  id: 'split-song',
  title: 'Split song',
  summary: 'Separate a song into vocals and instrumental WAV tracks.',
  operation: 'split-song',
  params: {},
  execution: 'client',
  privacy: 'in-browser',
  privacyNote: 'Your song stays on this device.',
  inputs: [{ id: 'song', kind: 'file', label: 'Choose file', required: true, accept: ['.mp3', '.wav', 'audio/mpeg', 'audio/wav', 'audio/x-wav'] }],
  outputs: [
    { kind: 'file', label: 'Download vocals WAV', downloadName: 'vocals.wav', mimeType: 'audio/wav' },
    { kind: 'file', label: 'Download instrumental WAV', downloadName: 'instrumental.wav', mimeType: 'audio/wav' },
  ],
  states: { idle: 'Choose a song', working: 'Reading your song', success: 'Tracks ready', error: 'Separation failed', empty: 'Choose an MP3 or WAV.' },
  validation: [{ id: 'song', rule: 'decodable audio', message: 'This file could not be read. Choose a playable MP3 or WAV.' }],
  limits: { maxItems: 1 },
  telemetry: [],
} satisfies CapabilityContract;

export const capabilityContracts: CapabilityContract[] = [splitSongContract];
export const capabilityRunners: Record<string, CapabilityRunner> = { 'split-song': splitSong };

export function capabilityById(id?: string): CapabilityContract | undefined {
  return id ? capabilityContracts.find(contract => contract.id === id) : undefined;
}
