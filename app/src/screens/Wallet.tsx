// The wallet parts of the header: the picker that lists every wallet in this browser (like Uniswap
// or Rabby), and the account button with its menu (copy, explorer, switch wallet, disconnect).
import { useEffect, useRef, useState } from "react";
import { Badge, Identicon, Modal, useToast } from "../ui/components";
import { ChainMark, Icon } from "../ui/icons";
import { INSTALL, metamaskAppLink, okxAppLink, phoneLike, remembered, useWallets, type Detected } from "../wallet";
import { chainLabel } from "../chain";
import "./wallet.css";

const safeIcon = (src: string) => (/^data:image\/(svg\+xml|png|webp|jpeg|gif)[;,]/i.test(src) ? src : "");

/** The picture a wallet sent with its announcement, or a plain wallet drawing. */
function WalletIcon({ d, size = 32 }: { d: Detected; size?: number }) {
  const src = safeIcon(d.info.icon);
  return src
    ? <img className="lk-wp-img" src={src} width={size} height={size} alt="" />
    : <span className="lk-wp-img lk-wp-fallback" style={{ width: size, height: size }}><Icon name="wallet" size={size * 0.6} /></span>;
}

export function WalletPicker({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (d: Detected) => void }) {
  const list = useWallets();
  const last = remembered(list);
  const phone = phoneLike();
  return (
    <Modal open={open} onClose={onClose} title="Connect a wallet">
      {list.length > 0 ? (
        <ul className="lk-wp" aria-label="Wallets found in this browser">
          {list.map((d) => (
            <li key={d.info.uuid}>
              <button type="button" className="lk-wp-i" onClick={() => onPick(d)}>
                <WalletIcon d={d} />
                <span className="lk-wp-name">{d.info.name}</span>
                {last?.info.uuid === d.info.uuid ? <Badge tone="safe">Last used</Badge> : <span className="lk-wp-tag">Detected</span>}
                <Icon name="chevron" size={18} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="lk-wp-none">
          {phone
            ? "A regular phone browser has no wallet. Open this page inside your wallet app instead."
            : "No wallet was found in this browser. Install one, then reload this page."}
        </p>
      )}

      {phone && list.length === 0 && (
        <div className="lk-wp-more">
          <b>Open in a wallet app</b>
          <div className="lk-wp-links">
            <a className="lk-btn lk-btn-primary lk-btn-md" href={okxAppLink()}>Open in OKX Wallet</a>
            <a className="lk-btn lk-btn-secondary lk-btn-md" href={metamaskAppLink()}>Open in MetaMask</a>
          </div>
        </div>
      )}
      <div className="lk-wp-more">
        <b>{list.length ? "Need another wallet?" : "No wallet yet?"}</b>
        <div className="lk-wp-links">
          <a className="lk-btn lk-btn-secondary lk-btn-sm" href={INSTALL.okx} target="_blank" rel="noreferrer">Get OKX Wallet <Icon name="external" size={14} /></a>
          <a className="lk-btn lk-btn-secondary lk-btn-sm" href={INSTALL.metamask} target="_blank" rel="noreferrer">Get MetaMask <Icon name="external" size={14} /></a>
        </div>
        <p className="lk-sub">Your wallet only shows this page your address. It never gives out your keys.</p>
      </div>
    </Modal>
  );
}

const SHORT = (a: string) => a.slice(0, 6) + "…" + a.slice(-4);

/** The connected account: picture, short address, network. Its menu has the usual wallet actions. */
export function AccountButton({ account, wallet, walletChain, chainId, explorer, role, onSwitch, onDisconnect, onAddChain }: {
  account: string; wallet: Detected | null; walletChain: number | null; chainId: number; explorer: string;
  role?: { label: string; tone: "neutral" | "safe" | "guard" };
  onSwitch: () => void; onDisconnect: () => void; onAddChain: () => void;
}) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const right = walletChain === null || walletChain === chainId;

  useEffect(() => {
    if (!open) return;
    const items = () => [...(menu.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
    items()[0]?.focus();
    const key = (e: KeyboardEvent) => {
      const all = items(), i = all.indexOf(document.activeElement as HTMLElement);
      if (e.key === "Escape") { setOpen(false); btn.current?.focus(); }
      else if (e.key === "ArrowDown") { e.preventDefault(); all[(i + 1) % all.length]?.focus(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); all[(i - 1 + all.length) % all.length]?.focus(); }
      else if (e.key === "Home") { e.preventDefault(); all[0]?.focus(); }
      else if (e.key === "End") { e.preventDefault(); all[all.length - 1]?.focus(); }
      else if (e.key === "Tab") setOpen(false);
    };
    const away = (e: MouseEvent) => { if (!menu.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener("keydown", key);
    window.addEventListener("mousedown", away);
    return () => { window.removeEventListener("keydown", key); window.removeEventListener("mousedown", away); };
  }, [open]);

  const act = (f: () => void) => () => { setOpen(false); f(); };
  const copy = () => navigator.clipboard?.writeText(account).then(() => toast("safe", "Address copied.")).catch(() => toast("danger", "Could not copy. Select the address and copy it by hand."));

  return (
    <span className="lk-acctw">
      <button ref={btn} type="button" className="lk-acctb" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}
        aria-label={`Account ${SHORT(account)}${role ? `, ${role.label}` : ""}, on ${chainLabel(walletChain ?? chainId)}. Open account menu`}>
        <Identicon address={account} size={22} />
        <code>{SHORT(account)}</code>
        <span className={right ? "lk-netdot" : "lk-netdot bad"} aria-hidden />
        {role && <Badge tone={role.tone}>{role.label}</Badge>}
      </button>
      {open && (
        <div ref={menu} className="lk-menu" role="menu" aria-label="Account">
          <div className="lk-menu-head">
            <Identicon address={account} size={36} />
            <div>
              <code title={account}>{SHORT(account)}</code>
              <span>{wallet?.info.name ?? "Browser wallet"}</span>
              <span><ChainMark size={12} test={chainId !== 196} /> {right ? chainLabel(walletChain ?? chainId) : <b className="lk-menu-bad">Wrong network: {chainLabel(walletChain)}</b>}</span>
            </div>
          </div>
          <button role="menuitem" onClick={act(copy)}><Icon name="copy" size={18} />Copy address</button>
          {/^https:/.test(explorer) && <a role="menuitem" href={`${explorer}/address/${account}`} target="_blank" rel="noreferrer" onClick={() => setOpen(false)}><Icon name="external" size={18} />View on OKLink</a>}
          <button role="menuitem" onClick={act(onAddChain)}><ChainMark size={18} test={chainId !== 196} />Add {chainLabel(chainId)} to wallet</button>
          <button role="menuitem" onClick={act(onSwitch)}><Icon name="swap" size={18} />Switch wallet</button>
          <button role="menuitem" className="lk-menu-off" onClick={act(onDisconnect)}><Icon name="logout" size={18} />Disconnect</button>
        </div>
      )}
    </span>
  );
}
