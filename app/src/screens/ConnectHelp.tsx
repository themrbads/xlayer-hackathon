// Getting a wallet connected. On a phone without a wallet the page cannot do much alone, so this says why,
// offers the wallet app's own link, and a QR so the page can be opened from another device.
import { useState } from "react";
import { Button, Card, useToast } from "../ui/components";
import { Qr } from "../ui/Qr";

/** The page as an "open in MetaMask" link. The wallet's browser loads the same address and connects by itself. */
export const walletLink = () => `https://link.metamask.io/dapp/${location.host}${location.pathname}${location.search}`;
export const hasWallet = () => !!(window as any).ethereum;
const phoneLike = () => matchMedia("(pointer: coarse)").matches || window.innerWidth < 700;

export function ConnectHelp({ connect, title = "Connect a wallet" }: { connect: () => void; title?: string }) {
  const toast = useToast();
  const [qr, setQr] = useState(false);
  const [tried, setTried] = useState(false);
  const link = walletLink();
  const copy = () => { navigator.clipboard?.writeText(location.href).then(() => toast("safe", "Link copied.")).catch(() => toast("danger", "Could not copy. Select the link and copy it by hand.")); };

  if (hasWallet()) {
    return (
      <Card title={title}>
        <div className="lk-form">
          <p className="lk-sub">Your wallet will ask you to allow this page to see your address. It never gets your keys.</p>
          <div className="lk-actions"><Button size="lg" icon="wallet" onClick={connect}>Connect wallet</Button></div>
          <div className="lk-connect-phone">
            <Button variant="ghost" size="sm" icon="qr" onClick={() => setQr(!qr)} aria-expanded={qr}>{qr ? "Hide the code" : "Using a phone wallet? Show a code"}</Button>
            {qr && <div className="lk-qrbox"><Qr text={link} size={168} label="Code that opens this page in a phone wallet" /><p className="lk-sub">Scan with your phone's camera. It opens this page inside MetaMask.</p></div>}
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
          : "No wallet was found in this browser. Install a browser wallet such as MetaMask or Rabby, then reload this page. Or use the code to open it on your phone."}</p>
        {phone
          ? <div className="lk-actions"><a className="lk-btn lk-btn-primary lk-btn-lg" href={link}>Open in MetaMask</a></div>
          : <div className="lk-actions"><Button size="lg" icon="wallet" onClick={() => setTried(true)}>Connect a browser wallet</Button></div>}
        {tried && <p className="lk-sub" role="status">Still no wallet here. Install MetaMask or Rabby for this browser, reload this page, then press the button again.</p>}
        <div className="lk-actions">
          <Button variant="secondary" icon="copy" onClick={copy}>Copy link</Button>
          <Button variant="ghost" icon="qr" onClick={() => setQr(!qr)} aria-expanded={qr}>{qr ? "Hide the code" : "Show a code"}</Button>
        </div>
        {(qr || !phone) && <div className="lk-qrbox"><Qr text={link} size={phone ? 200 : 168} label="Code that opens this page in a phone wallet" /><p className="lk-sub">Scan it from a phone with a wallet app. It opens this page inside MetaMask.</p></div>}
      </div>
    </Card>
  );
}
