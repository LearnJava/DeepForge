import { it } from "node:test";
import assert from "node:assert/strict";
import { range } from "../src/range.js";
it("range inclusive of end", () => assert.deepEqual(range(1, 5), [1, 2, 3, 4, 5]));
it("range single value", () => assert.deepEqual(range(3, 3), [3]));
it("range from zero", () => assert.deepEqual(range(0, 2), [0, 1, 2]));
