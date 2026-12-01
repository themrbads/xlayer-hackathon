import type { Address } from "viem";
import type { TokenMeta } from "./words";

export interface ActionRow {
  id: bigint; kind: number; token: string; to: string; amount: bigint; duration: bigint; data: string;
  eta: number; done: boolean; cancelled: boolean; held: boolean;
}
export interface TokenInfo extends TokenMeta { balance: bigint; cap: bigint; remaining: bigint }
export interface ActivityItem { key: string; name: string; args: any; block: bigint; time?: number }
export interface View {
  owner: Address; guardian: Address; delay: number; frozen: boolean; ownerUnfreeze: boolean; guardianUnfreeze: boolean;
  recipients: { address: string; activeAt: number }[];
  counterparties: string[];
  tokens: Record<string, TokenInfo>;
  actions: ActionRow[];
  approvals: { token: string; spender: string; expiry: number; amount: bigint; left: bigint }[];
  policy: { processor: string; circuit: string } | null;
  activity: ActivityItem[];
  frozenBy?: { by: string; time?: number };   // who froze it last, read from the history
  agent: boolean;     // the owner key is an AI agent
  version: 1 | 2;     // version 1 vaults have no lists, look-alike hold or agent mode
  twins: Record<string, string>; // saved address (lower case) -> the address it imitates, from LookalikeSaved
  now: number;        // chain time at the last read
  readAt: number;     // browser time at the last read, so the clock can tick between reads
}
export type Role = "owner" | "guardian" | "visitor";
