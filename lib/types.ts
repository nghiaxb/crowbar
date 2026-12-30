export type SweepCategory = "internal" | "docsAndConfig" | "externalContracts";

export interface SweepHit {
  file: string;
  line: number;
  text: string;
  matchedVariant: string;
  category: SweepCategory;
  contractReason?: string;
}

export interface SweepAuditResult {
  term: string;
  variants: string[];
  internal: SweepHit[];
  docsAndConfig: SweepHit[];
  externalContracts: SweepHit[];
  totalHits: number;
}

export interface FenceCommit {
  sha: string;
  date: string;
  author: string;
  subject: string;
  body: string;
  relatedTests: string[];
  patchExcerpt?: string;
}

export interface FenceResult {
  query: { path?: string; startLine?: number; endLine?: number; symbol?: string };
  commits: FenceCommit[];
}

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

export interface DecisionRecord {
  topic: string;
  category: string;
  decision: string;
  reason: string;
  updatedAt: string;
}

export interface LedgerState {
  projectRoot: string;
  decisions: DecisionRecord[];
}

export type HarnessName = "claude" | "antigravity" | "cursor";

export interface NormalizedHookEvent {
  harness: HarnessName;
  event: string;
  cwd: string;
  sessionId: string;
  toolName?: string;
  targetFile?: string;
  commandLine?: string;
  failed?: boolean;
  /** The user stopped the command. */
  interrupted?: boolean;
  /** What the command printed. */
  output?: string;
  errorText?: string;
  source?: string;
}

export interface GuardDecision {
  action: "allow" | "ask" | "deny";
  reason?: string;
}

export interface SessionSpiralState {
  /** The last check failed. */
  red: boolean;
  /** How many failures that check reported, when it said so. */
  failures: number | null;
  /** Code files edited since that check. */
  editedSinceRed: string[];
  /** Per file: edits made after a failed check that left the next check failing too. */
  failedFixes: Record<string, number>;
  pendingAntigravityNotice: string | null;
  promptedContracts: Record<string, boolean>;
  updatedAt: number;
}
