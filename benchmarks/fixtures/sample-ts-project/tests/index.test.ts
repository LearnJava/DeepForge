import { it } from "node:test";
import assert from "node:assert/strict";
import { parseAge } from "../src/index.js";
it("index exports parseAge", () => assert.equal(parseAge("7"), 7));
