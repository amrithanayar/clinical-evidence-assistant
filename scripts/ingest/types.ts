/** What every source reports back after ingesting. */
export interface IngestStats {
  documents: number;
  passages: number;
  skipped: { link: string; reason: string }[];
  /** Kept, but worth a look in the log (e.g. "newer advice published"). */
  flagged?: { link: string; note: string }[];
}

/** A source of guidance: a name for the logs and a function that fetches, chunks and saves it. */
export type IngestSource = {
  name: string;
  run: () => Promise<IngestStats>;
};
