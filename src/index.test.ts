import { test } from "node:test";
import assert from "node:assert/strict";
import { greet } from "./index.js";

test("ALG: greet gebruikt de standaardnaam", () => {
  assert.equal(greet(), "Hallo, wereld!");
});

test("ALG: greet gebruikt de meegegeven naam", () => {
  assert.equal(greet("Elwin"), "Hallo, Elwin!");
});
