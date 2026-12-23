export type RunningCall = { leader: number; startedAt: number; id: string; practice: boolean; stop?: boolean };
type Kill = (pid: number, signal: number) => unknown;
declare const m: {
  FILE: string;
  BEAT_MS: number;
  FRESH_MS: number;
  fileIn(dataDir: string): string;
  alive(leader: number, kill?: Kill): boolean;
  write(file: string, row: RunningCall): void;
  clear(file: string, leader: number): void;
  find(file: string, now?: number, kill?: Kill): RunningCall | null;
  askStop(file: string, leader: number): void;
  beat(file: string, mine: number[], id?: string): boolean;
};
export = m;
