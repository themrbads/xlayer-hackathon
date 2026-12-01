// Getting a wallet connected. On a phone without a wallet the page cannot do much alone, so this says why,
// offers the wallet apps' own links (OKX Wallet first, then MetaMask), and a QR so the page can be opened from another device.
import { useState } from "react";
import { Button, Card, Segmented, useToast } from "../ui/components";
import { Icon } from "../ui/icons";
import { Qr } from "../ui/Qr";
import { INSTALL, available, metamaskAppLink, okxAppLink, phoneLike } from "../wallet";

/** The page as an "open in MetaMask" link. The wallet's browser loads the same address and connects by itself. */
export const walletLink = metamaskAppLink;
export const hasWallet = () => available().length > 0;

type App = "okx" | "metamask";
const appLink = (a: App) => (a === "okx" ? okxAppLink() : metamaskAppLink());
const appName = (a: App) => (a === "okx" ? "OKX Wallet" : "MetaMask");

function PhoneCode({ size }: { size: number }) {
  const [app, setApp] = useState<App>("okx");
  return (
    <div className="lk-qrbox">
      <Segmented label="Wallet app for the code" value={app} onChange={setApp} options={[{ value: "okx", label: "OKX Wallet" }, { value: "metamask", label: "MetaMask" }]} />
      <Qr text={appLink(app)} size={size} label={`Code that opens this page in ${appName(app)}`} />
      <p className="lk-sub">Scan it with your phone's camera. It opens this page inside {appName(app)}.</p>
    </div>
  );
}

/** One slim line for someone who opened a vault without one of its keys: they can look, not act.
 *  With a wallet in the browser it connects in one tap; without one, it opens the full help below it. */
export function ViewOnly({ account, connect }: { account: string; connect: () => void }) {
  const [help, setHelp] = useState(false);
  const wallet = hasWallet();
  return (
    <>
      <div className="lk-role lk-role-view" role="status">
        <Icon name="eye" size={16} />
        <span className="lk-role-tx"><b>Viewing only</b> <span>{account ? "The connected wallet is not a key of this vault." : "Connect the owner or guardian wallet to act."}</span></span>
        {!account && (wallet
          ? <Button size="sm" variant="primary" icon="wallet" onClick={connect}>Connect</Button>
          : <Button size="sm" variant="secondary" icon="wallet" aria-expanded={help} onClick={() => setHelp(!help)}>{help ? "Hide" : "How to connect"}</Button>)}
      </div>
      {!account && !wallet && help && <ConnectHelp connect={connect} />}
    </>
  );
}

export function ConnectHelp({ connect, title = "Connect a wallet" }: { connect: () => void; title?: string }) {
  const toast = useToast();
  const [qr, setQr] = useState(false);
  const copy = () => { navigator.clipboard?.writeText(location.href).then(() => toast("safe", "Link copied.")).catch(() => toast("danger", "Could not copy. Select the link and copy it by hand.")); };

  if (hasWallet()) {
    return (
      <Card title={title}>
        <div className="lk-form">
          <p className="lk-sub">Your wallet will ask you to allow this page to see your address. It never gets your keys.</p>
          <div className="lk-actions"><Button size="lg" icon="wallet" onClick={connect}>Connect wallet</Button></div>
          <div className="lk-connect-phone">
            <Button variant="ghost" size="sm" icon="qr" onClick={() => setQr(!qr)} aria-expanded={qr}>{qr ? "Hide the code" : "Using a phone wallet? Show a code"}</Button>
            {qr && <PhoneCode size={168} />}
          </div>
        </div>
      </Card>
    );
  }
  const phone = phoneLike();
  return (
    <Card title={phone ? "Open this in your wallet app" : "Connect a browser wallet"}>
      <div className="lk-form">
        <p className="lk-sub">{phone
          ? "This page needs a wallet to know who you are, and a regular phone browser does not have one. Opening it inside your wallet app fixes that."
          : "No wallet was found in this browser. Install OKX Wallet or MetaMask for this browser, then reload this page. Or use the code to open it on your phone."}</p>
        {phone
          ? <div className="lk-actions">
              <a className="lk-btn lk-btn-primary lk-btn-lg" href={okxAppLink()}>Open in OKX Wallet</a>
              <a className="lk-btn lk-btn-secondary lk-btn-lg" href={metamaskAppLink()}>Open in MetaMask</a>
            </div>
          : <div className="lk-actions">
              <a className="lk-btn lk-btn-primary lk-btn-md" href={INSTALL.okx} target="_blank" rel="noreferrer"><Icon name="wallet" size={18} /><span>Get OKX Wallet</span></a>
              <a className="lk-btn lk-btn-secondary lk-btn-md" href={INSTALL.metamask} target="_blank" rel="noreferrer"><span>Get MetaMask</span></a>
              <Button variant="ghost" icon="refresh" onClick={() => location.reload()}>I installed one, reload</Button>
            </div>}
        <div className="lk-actions">
          <Button variant="secondary" icon="copy" onClick={copy}>Copy link</Button>
          <Button variant="ghost" icon="qr" onClick={() => setQr(!qr)} aria-expanded={qr}>{qr ? "Hide the code" : "Show a code"}</Button>
        </div>
        {(qr || !phone) && <PhoneCode size={phone ? 200 : 168} />}
      </div>
    </Card>
  );
}
