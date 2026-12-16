import { it } from "node:test";
import assert from "node:assert/strict";
import { median } from "../src/index.js";
it("median odd", () => assert.equal(median([3, 1, 2]), 2));
it("median even", () => assert.equal(median([4, 1, 3, 2]), 2.5));
it("median empty", () => assert.equal(median([]), null));
it("median single", () => assert.equal(median([5]), 5));
