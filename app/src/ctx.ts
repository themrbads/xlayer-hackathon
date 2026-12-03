import { createContext, useContext } from "react";
import type { Address, PublicClient } from "viem";
import type { ChainId } from "./chain";
import type { Role, View } from "./types";
import type { TokenMeta } from "./words";
import type { Names } from "./names";

export type Tab = "home" | "send" | "approvals" | "people" | "activity" | "agent" | "rules";

export interface VaultCtx {
  chainId: ChainId; client: PublicClient; vault: Address; view: View; role: Role; account: Address | "";
  now: number; busy: boolean; explorer: string; known: string[];
  run: (label: string, fn: () => Promise<`0x${string}`>, words?: { done?: string }) => Promise<boolean>;
  write: (functionName: string, args: any[], value?: bigint) => () => Promise<`0x${string}`>;
  meta: (token: string) => TokenMeta | undefined;
  connect: () => void;
  go: (t: Tab) => void;
  fromBlock: bigint;
  names: Names;          // names kept in this browser only
  invite: string;        // link that opens this vault for the guardian
}
export const VaultContext = createContext<VaultCtx | null>(null);
export const useV = () => { const c = useContext(VaultContext); if (!c) throw new Error("no vault"); return c; };
