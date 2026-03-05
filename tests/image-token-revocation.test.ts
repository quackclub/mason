import { describe, expect, it } from "bun:test";

import { extractUuidTokens } from "../src/security/image-token-revocation";

describe("extractUuidTokens", () => {
  it("finds UUID-like tokens in OCR text", () => {
    const tokens = extractUuidTokens(`
      Here is one token:
      01234567-89ab-cdef-0123-456789abcdef
      And another uppercase token:
      ABCDEFAB-CDEF-ABCD-EFAB-CDEFABCDEFAB
    `);

    expect(tokens).toEqual([
      "01234567-89ab-cdef-0123-456789abcdef",
      "ABCDEFAB-CDEF-ABCD-EFAB-CDEFABCDEFAB",
    ]);
  });

  it("ignores malformed values and deduplicates", () => {
    const tokens = extractUuidTokens(`
      01234567-89ab-cdef-0123-456789abcdef
      01234567-89ab-cdef-0123-456789abcdef
      01234567-89ab-cdef-0123-456789abcdeg
      12345
    `);

    expect(tokens).toEqual(["01234567-89ab-cdef-0123-456789abcdef"]);
  });
});
