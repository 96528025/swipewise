// Tiny JSON-file store. Good enough for a hackathon; swap for Postgres/SQLite when you need to.
// The web app and the CLI share it, so approvals clicked in the browser unblock a CLI run.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { config } from "./config";

export type User = { id: string; name: string; profileId?: string };
export type Site = { id: string; userId: string; name: string; loginUrl: string; connectedAt?: string };
export type Step = { at: string; tool: string; input: unknown; output: unknown; blocked?: boolean };
export type Run = {
  id: string;
  userId: string;
  choreId: string;
  status: "running" | "waiting_approval" | "succeeded" | "failed";
  sessionId?: string;
  viewerUrl?: string;
  traceId?: string;
  steps: Step[];
  summary?: string;
  error?: string;
  startedAt: string;
  endedAt?: string;
};
export type Approval = {
  id: string;
  runId: string;
  action: string;
  payee: string;
  amountUsd: number;
  reason: string;
  status: "pending" | "approved" | "denied" | "expired";
  decidedBy?: string;
  createdAt: string;
  decidedAt?: string;
  used?: boolean;
};
/** What the bank actually posted for a merchant, learned from statements. */
export type MerchantFact = { merchant: string; category: import("./cards/cards").Category; at: string; fromRunId?: string; /** The statement row this fact rests on. */ evidence?: string; approvedBy?: string; /** Category differed from the guess but the advice did not change, so no approval was requested. */ autoRecorded?: boolean };
export type Audit = {
  month: string;
  runId?: string;
  at: string;
  predictedUsd: number;
  creditedUsd: number;
  gapUsd: number;
  lines: { merchant: string; gapUsd: number; cause: "my belief was wrong" | "bank credited less than its own rate"; evidence: string }[];
};
/** A correction the agent wants to make to what it believes. Nothing changes until a human approves it. */
export type Proposal = {
  id: string;
  merchant: string;
  display: string;
  fromCategory: import("./cards/cards").Category;
  toCategory: import("./cards/cards").Category;
  evidence: string;
  oldAdvice: string;
  newAdvice: string;
  status: "pending" | "approved" | "rejected";
  decidedBy?: string;
  runId?: string;
  at: string;
};
export type Lesson = { choreId: string; text: string; fromRunId: string; at: string };
/** Every message in or out of Photon / Primitive (or their mocks), so the UI can show the conversation. */
export type Message = { id: string; channel: "photon" | "email" | "console"; direction: "in" | "out"; text: string; from?: string; at: string; mocked?: boolean };
type DB = {
  users: User[];
  sites: Site[];
  runs: Run[];
  approvals: Approval[];
  lessons: Lesson[];
  messages: Message[];
  merchantFacts?: MerchantFact[];
  proposals?: Proposal[];
  /** Posted transactions already checked, so a daily run only looks at what is new. */
  seenTx?: string[];
  /** Month-end check: cash back the agent predicted vs what the bank credited, with every dollar of the gap explained. */
  audits?: Audit[];
  /** Cards the user holds, imported from a wallet screenshot. Empty = use the whole catalog. */
  wallet?: import("./cards/cards").Card[];
  /** Every reward rate the agent may use, each with its source and exact quote. See lib/cards/cards.ts. */
  rules?: import("./cards/cards").SourcedRule[];
  /** Rules extracted from an email the user forwarded, waiting for the user's yes. */
  ruleProposals?: import("./cards/cards").SourcedRule[];
  /** Cap progress the user texted from their bank app, waiting for their "yes". */
  capProposal?: { cardId: string; card: string; earnedUsd: number; maxUsd: number; quote: string; source: string };
  /** Cards seen in a screenshot that the agent could not identify for sure and needs the user to confirm. */
  walletQuestions?: { id: string; seen: string; options: string[] }[];
  /** Where to send Photon updates. Captured from the first inbound message. */
  photonSpace?: { spaceId: string; senderId?: string };
};

const empty = (): DB => ({ users: [], sites: [], runs: [], approvals: [], lessons: [], messages: [] });
const file = () => path.resolve(config.dataDir, "db.json");

export function read(): DB {
  try {
    return { ...empty(), ...JSON.parse(fs.readFileSync(file(), "utf8")) };
  } catch {
    return empty();
  }
}

/** Read-modify-write. Atomic rename so a crash never leaves half a file. */
export function update<T>(fn: (db: DB) => T): T {
  const db = read();
  const out = fn(db);
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  const tmp = `${file()}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, file());
  return out;
}

export const id = (prefix: string) => `${prefix}_${crypto.randomBytes(6).toString("hex")}`;
export const now = () => new Date().toISOString();

export function getOrCreateUser(userId = "me"): User {
  return update((db) => {
    let u = db.users.find((x) => x.id === userId);
    if (!u) db.users.push((u = { id: userId, name: userId }));
    return u;
  });
}
