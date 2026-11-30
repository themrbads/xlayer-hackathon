import { describe, expect, it } from "vitest";
import page from "../index.html?raw";
import contractTests from "../../contracts/test/Latchkey.test.js?raw";

// The Proof section prints lines from a real test run. These checks keep it from drifting from the tests.
const titles = [...contractTests.matchAll(/^\s*it\("(.+)", async/gm)].map((m) => m[1]);
const decode = (s: string) => s.replace(/&amp;/g, "&").replace(/&#39;/g, "'");

describe("landing proof section", () => {
  it("prints only test names that exist in the contract tests", () => {
    const shown = [...page.matchAll(/<span class="ok" aria-hidden="true">✔<\/span> (.+?)(?: <span class="t">.*?<\/span>)?<\/span>/g)].map((m) => decode(m[1]));
    expect(shown).toHaveLength(7);
    for (const name of shown) expect(titles).toContain(name);
  });

  it("says the same total as the number of tests", () => {
    expect(page).toContain(`${titles.length} passing (`);
    expect(page).toContain(`${titles.length} tests in all`);
    expect(page).toContain(`and ${titles.length - 7} more tests`);
  });
});
