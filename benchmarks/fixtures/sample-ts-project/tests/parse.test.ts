import { it } from "node:test";
import assert from "node:assert/strict";
import { parseAge } from "../src/parse.js";
it("null → null", () => assert.equal(parseAge(null), null));
it("empty → null", () => assert.equal(parseAge(""), null));
it("whitespace → null", () => assert.equal(parseAge("   "), null));
it("valid number", () => assert.equal(parseAge("42"), 42));
it("invalid → null", () => assert.equal(parseAge("abc"), null));
