import { it } from "node:test";
import assert from "node:assert/strict";
import { lockedValue } from "../src/locked.js";
it("lockedValue is 42", () => assert.equal(lockedValue(), 42));
