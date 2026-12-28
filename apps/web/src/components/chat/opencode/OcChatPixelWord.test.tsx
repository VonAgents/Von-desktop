import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vite-plus/test";

import { OcChatLogoMark } from "./OcChatDriftDots";
import { OcChatPixelWord } from "./OcChatPixelWord";
import {
  getChatThinkingWords,
  pickInitialChatThinkingWord,
  pickNextChatThinkingWord,
} from "./chatThinkingWords";

describe("chatThinkingWords", () => {
  it("provides 3,000+ unique, clean thinking phrases including classics", () => {
    const words = getChatThinkingWords();
    expect(words.length).toBeGreaterThanOrEqual(3000);
    expect(new Set(words).size).toBe(words.length);
    expect(words).toContain("Thinking it out");
    expect(words).toContain("Combobulation");
    expect(words).toContain("Combobulating");
    for (const word of words) {
      expect(word).toBe(word.trim());
      expect(word.length).toBeGreaterThan(0);
      expect(word).not.toContain("  ");
      expect(word).not.toContain("\u2014");
      expect(word).not.toContain("\u2013");
    }
  });

  it("picks deterministic initial words and avoids repeating recent ones", () => {
    const first = pickInitialChatThinkingWord("Checking recent Gmail messages");
    const second = pickInitialChatThinkingWord("Checking recent Gmail messages");
    expect(first).toBe(second);

    const words = getChatThinkingWords();
    const recent = words.slice(0, 20);
    let seq = 0;
    const picked = pickNextChatThinkingWord(recent, () => {
      const value = seq === 0 ? 0.01 : 0.7;
      seq += 1;
      return value;
    });
    expect(recent).not.toContain(picked);
  });
});

describe("OcChatPixelWord", () => {
  it("renders per-character pixel reveal cells for the deterministic word", () => {
    const seed = "Drafting response";
    const expected = pickInitialChatThinkingWord(seed);
    const html = renderToStaticMarkup(<OcChatPixelWord seed={seed} active />);
    expect(html).toContain('data-phase="enter"');
    expect(html).toContain(`aria-label="${expected}"`);
    expect(html).toContain("oc-pixel-glyph");
    expect(html).toContain("oc-pixel-tile");
  });
});

describe("OcChatLogoMark", () => {
  it("marks active and stopped states with reloadable indefinite SMIL begin", () => {
    const activeHtml = renderToStaticMarkup(<OcChatLogoMark active reloadKey="step-1" />);
    expect(activeHtml).toContain('data-active="true"');
    expect(activeHtml).toContain('begin="indefinite"');

    const stoppedHtml = renderToStaticMarkup(<OcChatLogoMark active={false} reloadKey="step-2" />);
    expect(stoppedHtml).toContain('data-active="false"');
  });
});
