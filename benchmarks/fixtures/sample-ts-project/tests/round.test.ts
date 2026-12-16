import { it } from "node:test";
import assert from "node:assert/strict";
import { roundTo } from "../src/round.js";
it("rounds to 2 digits", () => assert.equal(roundTo(1.2345, 2), 1.23));
it("rounds to 3 digits", () => assert.equal(roundTo(3.14159, 3), 3.142));
