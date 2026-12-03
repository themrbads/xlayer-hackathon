// The living design system sheet: every token and component, in every state, on one page.
import { createRoot } from "react-dom/client";
import { useState } from "react";
import {
  AddressChip, AddressInput, AmountInput, Badge, Banner, Button, Card, Disclosure, EmptyState, Field, HoldRing, IconButton, List,
  Modal, Row, Segmented, Select, Skeleton, Stat, Stepper, Tabs, TextInput, ThemeToggle, ToastProvider, Toggle, useToast, type Tone,
} from "./ui/components";
import { Icon, Mark, type IconName } from "./ui/icons";
import "./design.css";

// the same rule as the app: dark unless the person chose light
try { document.documentElement.dataset.theme = localStorage.getItem("lk-theme") === "light" ? "light" : "dark"; } catch { document.documentElement.dataset.theme = "dark"; }

const swatches: { group: string; items: [string, string, string][] }[] = [
  { group: "Paper and ink", items: [["--bg", "Page", "Near-black (dark, the default) or white"], ["--surface", "Plate", "Cards and inputs"], ["--surface-2", "Inset", "Wells, tabs, chips"], ["--line", "Line", "Hairlines"], ["--ink", "Ink", "Text"], ["--ink-2", "Ink 2", "Body copy"], ["--ink-3", "Ink 3", "Hints and labels"]] },
  { group: "Meaning", items: [["--latch", "Latch", "Held, waiting, the main button in dark"], ["--safe", "Safe", "Protected, done, allowed"], ["--danger", "Stop", "Frozen, cancel, refuse"], ["--guard", "Guardian", "The second key"]] },
];
const type: [string, string, string][] = [["Display 48", "var(--t-3xl)", "var(--font-display)"], ["Title 30", "var(--t-2xl)", "var(--font-display)"], ["Heading 22", "var(--t-xl)", "var(--font-display)"], ["Body 15.5", "var(--t-md)", "var(--font-ui)"], ["Small 13.5", "var(--t-sm)", "var(--font-ui)"], ["Address 14", "14px", "var(--font-mono)"]];
const icons: IconName[] = ["lock", "unlock", "key", "shield", "clock", "check", "x", "warn", "info", "copy", "external", "snow", "phone", "plus", "arrow", "send", "user", "link", "eye", "trash", "refresh", "chevron", "book", "list", "sun", "moon"];
const tones: Tone[] = ["neutral", "safe", "wait", "danger", "guard"];

function Section({ id, title, why, children }: { id: string; title: string; why?: string; children: React.ReactNode }) {
  return <section id={id} className="ds-sec"><h2>{title}</h2>{why && <p className="ds-why">{why}</p>}<div className="ds-body">{children}</div></section>;
}

function Sheet() {
  const [seg, setSeg] = useState(1440); const [tab, setTab] = useState("a"); const [on, setOn] = useState(true); const [modal, setModal] = useState(false);
  const [addr, setAddr] = useState("0x5fbdb2315678afecb367f032d93f642f64180aa3"); const [amt, setAmt] = useState("0.25");
  const toast = useToast();
  return (
    <div className="ds">
      <header className="ds-top"><a className="ds-brand" href="../"><Mark size={30} /><span>Latchkey</span></a><span className="ds-tag">Design system</span><ThemeToggle /></header>
      <main>
        <div className="ds-hero">
          <h1>One idea, used everywhere: the latch.</h1>
          <p>Latchkey holds money for a set time, so the interface is white paper and ink with one hot colour, latch orange, used only where something is held or needs a decision. Green means safe. Red means stop. Violet-blue marks the guardian's key. If a screen needs a new colour, the idea is wrong, not the palette.</p>
          <nav aria-label="Sections">{["Colour", "Type", "Space and shape", "Buttons", "Fields", "Feedback", "Data", "Signature", "Icons"].map((s) => <a key={s} href={`#${s.toLowerCase().replace(/ /g, "-")}`}>{s}</a>)}</nav>
        </div>

        <Section id="colour" title="Colour" why="Roles, not shades. Every colour below has a light and a dark value in tokens.css. Contrast is checked for text on its own tint.">
          {swatches.map((g) => (
            <div key={g.group}><h3>{g.group}</h3><div className="ds-sw">{g.items.map(([v, n, d]) => <div key={v} className="ds-swi"><i style={{ background: `var(${v})` }} /><b>{n}</b><code>{v}</code><span>{d}</span></div>)}</div></div>
          ))}
          <div><h3>Tints (backgrounds for notices)</h3><div className="ds-sw">{["--latch-bg", "--safe-bg", "--danger-bg", "--guard-bg", "--note-bg"].map((v) => <div key={v} className="ds-swi"><i style={{ background: `var(${v})` }} /><code>{v}</code></div>)}</div></div>
        </Section>

        <Section id="type" title="Type" why="DM Sans for headings and for everything you read and click. Spline Sans Mono for addresses and numbers you compare character by character.">
          <div className="ds-type">{type.map(([n, s, f]) => <div key={n}><small>{n}</small><span style={{ fontSize: s, fontFamily: f, fontWeight: f.includes("display") ? 600 : 500, lineHeight: 1.15 }}>{f.includes("mono") ? "0x5fbd…aa3  0xe0C9…6338" : "Thieves are fast. Make them wait."}</span></div>)}</div>
        </Section>

        <Section id="space-and-shape" title="Space and shape" why="A 4px base. Corners are generous because the product should feel like a solid object, not a spreadsheet. Plates have a soft lift, never a heavy shadow.">
          <div className="ds-space">{[4, 8, 12, 16, 24, 32, 48].map((n) => <div key={n}><i style={{ width: n, height: n }} /><small>{n}</small></div>)}</div>
          <div className="ds-shapes">{["--r-sm", "--r-md", "--r-lg", "--r-xl", "--r-pill"].map((r) => <div key={r} style={{ borderRadius: `var(${r})` }}><code>{r}</code></div>)}</div>
        </Section>

        <Section id="buttons" title="Buttons" why="One primary action per screen. Danger buttons are soft until you hover, so a stop is easy to find and hard to hit by accident.">
          <div className="ds-row"><Button>Primary</Button><Button variant="secondary">Secondary</Button><Button variant="ghost">Ghost</Button><Button variant="danger" icon="snow">Freeze</Button><Button variant="latch" icon="arrow">Latch</Button></div>
          <div className="ds-row"><Button size="sm">Small</Button><Button size="lg" icon="arrow">Large</Button><Button loading>Working</Button><Button disabled>Disabled</Button><IconButton icon="copy" label="Copy" /></div>
        </Section>

        <Section id="fields" title="Fields" why="Label above, hint below, error replaces the hint. Addresses are shown in groups of four with the first and last groups in bold, because those are the parts scammers copy.">
          <div className="ds-grid">
            <Field label="Text" hint="A short hint sits here." children={(id) => <TextInput id={id} placeholder="Type something" />} />
            <Field label="With an error" error="That is not a full address." children={(id) => <TextInput id={id} mono invalid defaultValue="0x12" />} />
            <Field label="Address" children={(id) => <AddressInput id={id} value={addr} onChange={setAddr} />} />
            <Field label="Amount" aside="In vault: 0.05 OKB" children={(id) => <AmountInput id={id} value={amt} onChange={setAmt} symbol="OKB" />} />
            <Field label="Select" children={(id) => <Select id={id}><option>OKB</option><option>USDT</option></Select>} />
            <Field label="Choice" children={() => <Segmented label="Wait" value={seg} onChange={setSeg} options={[{ value: 2, label: "2 min", hint: "demo" }, { value: 60, label: "1 hour" }, { value: 1440, label: "24 hours", hint: "usual" }]} />} />
          </div>
          <div className="ds-row"><Toggle checked={on} onChange={setOn} label="Example switch" /><span>Switch</span></div>
        </Section>

        <Section id="feedback" title="Feedback" why="Say what happened, what it means and what to do, in that order. Never show a raw error.">
          <div className="ds-stack">{tones.map((t) => <Banner key={t} tone={t} title={`${t[0].toUpperCase() + t.slice(1)} notice`}>One or two plain sentences. Tell people what happens next.</Banner>)}</div>
          <div className="ds-row">{tones.map((t) => <Badge key={t} tone={t}>{t}</Badge>)}<Badge tone="wait" icon="clock">held</Badge></div>
          <div className="ds-row"><Button variant="secondary" onClick={() => toast("safe", "Send done.", "#")}>Show a toast</Button><Button variant="secondary" onClick={() => setModal(true)}>Show the confirm sheet</Button></div>
          <Modal open={modal} onClose={() => setModal(false)} title="Check before you send" footer={<><Button variant="ghost" onClick={() => setModal(false)}>Back</Button><Button icon="send" onClick={() => setModal(false)}>Start the wait</Button></>}>
            <p>On a phone this slides up from the bottom. It repeats the amount, the address and what will happen.</p>
          </Modal>
          <EmptyState icon="clock" title="Nothing is waiting">An empty state says why, and what will fill it.</EmptyState>
          <div className="ds-stack"><Skeleton h={18} w="60%" /><Skeleton h={18} /><Skeleton h={18} w="80%" /></div>
        </Section>

        <Section id="data" title="Data" why="Stats lead with the number. Rows pair an icon with a sentence, never a bare code. Addresses are chips with copy and explorer.">
          <div className="ds-grid"><Stat label="OKB" value="0.049" sub="native coin" /><Stat label="Left today" value="0.02" sub="of 0.02 OKB" tone="safe" /></div>
          <Card title="A card"><List>
            <Row icon="user" tone="safe" title="Saved address" meta="active" right={<AddressChip address="0x5fbdb2315678afecb367f032d93f642f64180aa3" explorer="#" />} />
            <Row icon="clock" tone="wait" title="Held 0.001 OKB to 0x0000…dEaD" meta="Ready in 1 minute" />
            <Row icon="snow" tone="danger" title="Vault frozen" meta="30 Nov, 9:12 AM" />
          </List></Card>
          <Tabs label="Example tabs" value={tab} onChange={setTab} tabs={[{ id: "a", label: "Overview", count: 1 }, { id: "b", label: "Send" }, { id: "c", label: "Activity" }]} />
          <Stepper steps={["Guardian", "Rules", "Review"]} current={1} />
          <Disclosure title="A disclosure">Detail that most people do not need, one tap away.</Disclosure>
        </Section>

        <Section id="signature" title="Signature: the hold ring" why="The idea of the product in one component. While something is held, the ring drains and shows the time. When the wait is over, it fills green. The hero, the waiting list and the landing page all use it.">
          <div className="ds-row"><HoldRing remaining={61200} total={86400} /><HoldRing remaining={900} total={86400} /><HoldRing remaining={0} total={86400} /><Mark size={64} /><Mark size={64} held={false} /></div>
        </Section>

        <Section id="icons" title="Icons" why="One stroke weight, 24 grid, always paired with a label somewhere nearby.">
          <div className="ds-icons">{icons.map((i) => <div key={i}><Icon name={i} size={22} /><small>{i}</small></div>)}</div>
        </Section>
      </main>
      <footer className="ds-foot">Latchkey is unaudited and built for the X Layer TapeOut Accelerate hackathon. <a href="../">Home</a> · <a href="../app/">Open the app</a></footer>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<ToastProvider><Sheet /></ToastProvider>);
