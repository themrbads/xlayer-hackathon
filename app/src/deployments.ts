// What we put on X Layer mainnet, read at build time. The file only exists after the mainnet deploy
// (contracts/scripts/mainnet.js), so it is imported through a glob: when it is missing the app still builds.
import type { Address, Hex } from "viem";

export interface MainnetDeploy {
  chainId: 196;
  processor?: Address;
  processorTx?: Hex;
  standard?: { id: number; name: string; gates: number; tx: Hex };
  strict?: { id: number; name: string; gates: number; tx: Hex };
  vault?: Address;
  fromBlock?: number;
}

const found = import.meta.glob("../../contracts/deployments/xlayer.json", { eager: true, import: "default" }) as Record<string, MainnetDeploy>;
export const MAINNET: MainnetDeploy | undefined = Object.values(found)[0];

/** The transaction that taped out this circuit, when it is one of ours. */
export function tapeoutTx(chainId: number, processor: string, circuit: string): Hex | undefined {
  if (chainId !== 196 || !MAINNET?.processor || MAINNET.processor.toLowerCase() !== processor.toLowerCase()) return undefined;
  return [MAINNET.standard, MAINNET.strict].find((c) => c && String(c.id) === circuit)?.tx;
}
