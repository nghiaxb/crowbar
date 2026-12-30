export interface HotspotEntry {
  file: string;
  commits: number;
  fixCommits: number;
}

export interface CoChangePair {
  fileA: string;
  fileB: string;
  sharedCommits: number;
  jaccard: number;
}

export interface HotspotResult {
  scopePath: string;
  commitsAnalyzed: number;
  hotspots: HotspotEntry[];
  coChanges: CoChangePair[];
}

export interface CutFileState {
  existed: boolean;
  /** Name of the copy in the snapshot folder; missing when the file was too large or no regular file. */
  copy?: string;
}

export interface CutSnapshot {
  projectRoot: string;
  headSha: string | null;
  /** Git tree of the index at snapshot time. */
  indexTree: string | null;
  createdAt: string;
  files: Record<string, CutFileState>;
}

export interface CutRevert {
  reverted: string[];
  kept: Array<{ file: string; reason: string }>;
  /** Files changed since the snapshot that were not named, and so left alone. */
  notReverted: string[];
  backupDir: string | null;
}

export interface CutDone {
  files: string[];
  netLines: number;
}
