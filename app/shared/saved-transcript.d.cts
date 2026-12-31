export type CorrectionInfo = { at: number; use: boolean; usd: number; model: string };
export const ORIGINAL: string;
export const CORRECTED: string;
export const CORRECTION_INFO: string;
export function correctionInfo(dir: string): CorrectionInfo | null;
export function transcriptFile(dir: string): string;
export function useCorrection(dir: string, use: boolean): CorrectionInfo | null;
export function estimateUsd(audio: { seconds: number; bytes: number; oneSide?: boolean }): number;
export function usdFor(seconds: number, sides: number, keyterms: boolean): number;
