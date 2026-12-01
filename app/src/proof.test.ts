import { describe, expect, it } from "vitest";
import page from "../index.html?raw";
import v1Tests from "../../contracts/test/Latchkey.test.js?raw";
import v2Tests from "../../contracts/test/v2.test.js?raw";

// The Proof section prints lines from a real test run. These checks keep it from drifting from the tests.
const titles = [...(v1Tests + "\n" + v2Tests).matchAll(/^\s*it\("(.+)", (?:async )?\(/gm)].map((m) => m[1]);
// only the Proof section: other sections (the agent demo card) also use ✔ marks that are not test names
const start = page.indexOf('id="attacks"');
const proof = page.slice(start, page.indexOf("</section>", start));
const decode = (s: string) => s.replace(/&amp;/g, "&").replace(/&#39;/g, "'");

describe("landing proof section", () => {
  it("prints only test names that exist in the contract tests", () => {
    const shown = [...proof.matchAll(/<span class="ok" aria-hidden="true">✔<\/span> (.+?)(?: <span class="t">.*?<\/span>)?<\/span>/g)].map((m) => decode(m[1]));
    expect(shown.length).toBeGreaterThan(0);
    for (const name of shown) expect(titles).toContain(name);
  });

  it("says the same total as the number of tests", () => {
    expect(page).toContain(`${titles.length} passing (`);
    expect(page).toContain(`${titles.length} tests in all`);
    const shown = [...proof.matchAll(/<span class="ok" aria-hidden="true">✔<\/span>/g)].length;
    expect(page).toContain(`and ${titles.length - shown} more tests`);
  });
});
