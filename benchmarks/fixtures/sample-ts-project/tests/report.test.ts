import { it } from "node:test";
import assert from "node:assert/strict";
import { formatReport } from "../src/report.js";
it("average of [1,2,2] is 1.67", () => assert.equal(formatReport([1, 2, 2]), "Average: 1.67"));
it("empty → n/a", () => assert.equal(formatReport([]), "Average: n/a"));
it("average of [1,2] is 1.5", () => assert.equal(formatReport([1, 2]), "Average: 1.5"));
