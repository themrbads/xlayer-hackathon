// Names for addresses ("Mum", "Landlord"). The contract only stores addresses, so a name lives in this
// browser only: it is not on the chain, and another device or another person will not see it.
import { useCallback, useEffect, useMemo, useState } from "react";

const key = (vault: string) => `lk-names:${vault.toLowerCase()}`;
const read = (vault: string): Record<string, string> => {
  try { return JSON.parse(localStorage.getItem(key(vault)) || "{}"); } catch { return {}; }
};

export interface Names { get: (address: string) => string | undefined; set: (address: string, name: string) => void; all: Record<string, string> }

export function useNames(vault: string): Names {
  const [all, setAll] = useState<Record<string, string>>(() => read(vault));
  useEffect(() => {
    setAll(read(vault));
    const on = () => setAll(read(vault));
    window.addEventListener("lk-names", on);
    window.addEventListener("storage", on);
    return () => { window.removeEventListener("lk-names", on); window.removeEventListener("storage", on); };
  }, [vault]);
  const get = useCallback((a: string) => all[a.toLowerCase()], [all]);
  const set = useCallback((a: string, name: string) => {
    const next = { ...read(vault) };
    if (name.trim()) next[a.toLowerCase()] = name.trim().slice(0, 40); else delete next[a.toLowerCase()];
    try { localStorage.setItem(key(vault), JSON.stringify(next)); } catch { /* storage blocked: the name lasts until the page closes */ }
    setAll(next);
    window.dispatchEvent(new Event("lk-names"));
  }, [vault]);
  return useMemo(() => ({ get, set, all }), [get, set, all]);
}
