// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

describe("number forms", () => {
  it("also fit numbers written for the reader (2,015)", async () => {
    const { i18n, t, fmtNum } = await import("./i18n/index.svelte");
    const was = i18n.lang;
    i18n.lang = "en";
    expect(t("sb.words", { n: fmtNum(2015) })).toBe("2,015 words");
    expect(t("sb.words", { n: fmtNum(1) })).toBe("1 word");
    i18n.lang = "ru";
    expect(t("sb.words", { n: fmtNum(2021) })).toMatch(/^2\s021 [а-я]+$/);
    i18n.lang = was;
  });
});
