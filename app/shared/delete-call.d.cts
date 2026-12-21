export type DeleteFailure = { what: "call" | "rescue" | "people"; why: string };
export type DeleteResult = { ok: boolean; found: boolean; failed: DeleteFailure[] };
export function deleteCall(callsDir: string, id: string, o?: { peopleFile?: string; rescueBases?: string[] }): DeleteResult;
export function dropCallFromPeople(file: string, id: string): boolean;
export function failText(r: DeleteResult): string;
