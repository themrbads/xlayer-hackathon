// Address pictures in the "blockies" style most wallets use (MetaMask, Etherscan, OKLink):
// an 8 by 8 mirrored pattern in three colours, seeded from the address. The same address always
// gets the same picture, in any letter case, so a changed picture is a quick sign of a changed address.
// It is a hint only. Look-alike addresses are caught by the address check, not by this.

export interface Blockie { size: number; color: string; bg: string; spot: string; cells: number[] }

export function blockie(address: string, size = 8): Blockie {
  const seed = address.toLowerCase();
  const s = [0, 0, 0, 0];
  for (let i = 0; i < seed.length; i++) s[i % 4] = ((s[i % 4] << 5) - s[i % 4] + seed.charCodeAt(i)) | 0;
  const rand = () => {
    const t = s[0] ^ (s[0] << 11);
    s[0] = s[1]; s[1] = s[2]; s[2] = s[3];
    s[3] = s[3] ^ (s[3] >> 19) ^ t ^ (t >> 8);
    return (s[3] >>> 0) / ((1 << 31) >>> 0);
  };
  const colour = () => {
    const h = Math.floor(rand() * 360);
    const sat = rand() * 60 + 40;
    const l = (rand() + rand() + rand() + rand()) * 25;
    return `hsl(${h} ${sat.toFixed(1)}% ${l.toFixed(1)}%)`;
  };
  const color = colour(), bg = colour(), spot = colour();
  const half = Math.ceil(size / 2), cells: number[] = [];
  for (let y = 0; y < size; y++) {
    const row: number[] = [];
    for (let x = 0; x < half; x++) row.push(Math.floor(rand() * 2.3)); // 0 background, 1 colour, 2 spot
    const mirror = row.slice(0, size - half).reverse();
    cells.push(...row, ...mirror);
  }
  return { size, color, bg, spot, cells };
}
