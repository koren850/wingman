export type AudioInfo = { seconds: number; bytes: number; keep: boolean; deleteAfter: number; oneSide?: boolean };
export const AUDIO_FILE: string;
export const AUDIO_INFO: string;
export const KEEP_DAYS: number;
export function audioInfo(dir: string): AudioInfo | null;
export function setKeep(dir: string, keep: boolean, now?: number): AudioInfo | null;
export function deleteAudio(dir: string): void;
export function sweepAudio(callsDir: string, now?: number): string[];
