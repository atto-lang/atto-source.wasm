import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {fileURLToPath} from "node:url";
import {
  stateRegionAuthorizesRelease,
  stateRegionProvenance,
  stateRegionReleaseRecord
} from "../src/state-region-provenance.mjs";
import {
  stateRegionRequirement,
  stateRegionRequirementAuthorizesRelease
} from "../src/state-region-requirement.mjs";

const vectors = JSON.parse(fs.readFileSync(
  fileURLToPath(new URL("../contracts/v1/state-region-provenance-v1.json", import.meta.url)),
  "utf8"));

test("canonical state-region provenance vectors fail closed", () => {
  const borrow = stateRegionProvenance(vectors.borrow);
  assert.equal(vectors.invalidReleases.length, 9);
  assert.equal(stateRegionAuthorizesRelease(borrow, vectors.validRelease), true);
  for (const {name, release} of vectors.invalidReleases) {
    assert.equal(stateRegionAuthorizesRelease(borrow, release), false, name);
  }
});

test("derived release preserves exact identity but not borrow action", () => {
  const borrow = stateRegionProvenance(vectors.borrow);
  const release = stateRegionReleaseRecord(borrow);
  assert.equal(release.action, "release");
  assert.equal(stateRegionAuthorizesRelease(borrow, release), true);
  assert.throws(() => stateRegionReleaseRecord(release), /only a borrow/);
});

test("malformed or unsafe numeric provenance is rejected", () => {
  for (const patch of [
    {executionSlot: 0},
    {executionGeneration: 0},
    {regionId: -1},
    {loanId: 1.5},
    {executionId: Number.MAX_SAFE_INTEGER + 1},
    {place: " "},
    {kind: "exclusive"},
    {action: "drop"},
    {contractVersion: "2.0"}
  ]) {
    assert.throws(() => stateRegionProvenance({...vectors.borrow, ...patch}));
  }
});

test("inherited and getter-backed state-region fields are not valid receipts", () => {
  const inherited = Object.create(vectors.borrow);
  assert.throws(() => stateRegionProvenance(inherited), /plain state-region|missing own/);
  const getterBacked = {...vectors.borrow};
  Object.defineProperty(getterBacked, "executionId", {
    enumerable: true,
    get() { return vectors.borrow.executionId; }
  });
  assert.throws(() => stateRegionProvenance(getterBacked), /accessor forbidden/);

  const validRequirement = {
    contractVersion: "1.0",
    regionBinding: "inventory",
    executionBinding: "current-logical-execution",
    generationFence: true,
    loanId: 501,
    place: "inventory.stock",
    kind: "read",
    action: "borrow"
  };
  assert.throws(() => stateRegionRequirement(Object.create(validRequirement)),
    /plain state-region|missing own/);
  const getterRequirement = {...validRequirement};
  Object.defineProperty(getterRequirement, "loanId", {
    enumerable: true,
    get() { return 501; }
  });
  assert.throws(() => stateRegionRequirement(getterRequirement),
    /accessor forbidden/);
});

test("schema additionalProperties=false rejects smuggled runtime memory authority", () => {
  for (const [name, value] of [
    ["memory", new ArrayBuffer(8)],
    ["buffer", new ArrayBuffer(8)],
    ["regionPointer", 1234],
    ["trusted", true]
  ]) {
    assert.throws(
      () => stateRegionProvenance({...vectors.borrow, [name]: value}),
      /unknown state-region provenance field/);
  }
  const borrowing = stateRegionProvenance(vectors.borrow);
  assert.equal(stateRegionAuthorizesRelease(
    borrowing, stateRegionReleaseRecord(borrowing)), true);
});

test("metadata record is immutable and does not expose actor linear memory", () => {
  const metadata = stateRegionProvenance(vectors.borrow);
  assert.equal(Object.isFrozen(metadata), true);
  assert.equal("buffer" in metadata, false);
  assert.equal("memory" in metadata, false);
  assert.throws(() => {
    metadata.executionGeneration = 999;
  }, TypeError);
});


test("compile-time requirement never contains concrete runtime identity", () => {
  const borrow = stateRegionRequirement({
    contractVersion: "1.0",
    regionBinding: "inventory",
    executionBinding: "current-logical-execution",
    generationFence: true,
    loanId: 501,
    place: "inventory.stock",
    kind: "write",
    action: "borrow"
  });
  const release = stateRegionRequirement({...borrow, action: "release"});
  assert.equal(stateRegionRequirementAuthorizesRelease(borrow, release), true);

  for (const [field, value] of [
    ["regionId", 9],
    ["regionGeneration", 3],
    ["runtimeDomain", 7],
    ["executionId", 1001],
    ["executionSlot", 41],
    ["executionGeneration", 6]
  ]) {
    assert.throws(
      () => stateRegionRequirement({...borrow, [field]: value}),
      /must not contain/);
  }
  for (const [name, value] of [
    ["memory", new ArrayBuffer(8)],
    ["capability", true],
    ["runtimePointer", 7]
  ]) {
    assert.throws(
      () => stateRegionRequirement({...borrow, [name]: value}),
      /unknown state-region requirement field/);
  }
  assert.throws(
    () => stateRegionRequirement({...borrow, generationFence: false}),
    /generation fenced/);
});

test("nonenumerable, symbol, and custom-prototype metadata cannot smuggle authority", () => {
  const validRequirement = {
    contractVersion: "1.0",
    regionBinding: "inventory",
    executionBinding: "current-logical-execution",
    generationFence: true,
    loanId: 501,
    place: "inventory.stock",
    kind: "read",
    action: "borrow"
  };
  for (const [validate, good] of [
    [stateRegionProvenance, vectors.borrow],
    [stateRegionRequirement, validRequirement]
  ]) {
    const hidden = {...good};
    Object.defineProperty(hidden, "memory", {
      value: new ArrayBuffer(8), enumerable: false
    });
    assert.throws(() => validate(hidden), /unknown state-region/);

    const symbolic = {...good, [Symbol("guestMemory")]: new ArrayBuffer(8)};
    assert.throws(() => validate(symbolic), /unknown state-region/);

    const inherited = Object.assign(Object.create({memory: new ArrayBuffer(8)}), good);
    assert.throws(() => validate(inherited), /plain state-region/);

    // JSON.parse and trusted null-prototype records remain supported.
    assert.doesNotThrow(() => validate(JSON.parse(JSON.stringify(good))));
    assert.doesNotThrow(() => validate(Object.assign(Object.create(null), good)));
  }
});

test("state-region version getters cannot execute before descriptor refusal", () => {
  let getterCalls = 0;
  const forged = {...vectors.borrow};
  Object.defineProperty(forged, "contractVersion", {
    enumerable: true,
    get() { getterCalls++; throw new Error("guest getter executed"); }
  });
  assert.throws(() => stateRegionProvenance(forged), /accessor forbidden/);
  assert.equal(getterCalls, 0, "untrusted provenance getter executed");

  const requirement = {
    contractVersion: "1.0",
    regionBinding: "inventory",
    executionBinding: "current-logical-execution",
    generationFence: true,
    loanId: 501,
    place: "inventory.stock",
    kind: "read",
    action: "borrow"
  };
  Object.defineProperty(requirement, "contractVersion", {
    enumerable: true,
    get() { getterCalls++; throw new Error("guest requirement getter executed"); }
  });
  assert.throws(() => stateRegionRequirement(requirement), /accessor forbidden/);
  assert.equal(getterCalls, 0, "untrusted requirement getter executed");
});


test("JSON/WASM loan IDs accept the exact-number ceiling and fail closed above it", () => {
  const max = Number.MAX_SAFE_INTEGER;
  const upper = stateRegionProvenance({
    ...vectors.borrow,
    regionId: max,
    regionGeneration: max,
    runtimeDomain: max,
    executionId: max,
    executionSlot: max,
    executionGeneration: max,
    loanId: max
  });
  assert.equal(stateRegionAuthorizesRelease(upper, stateRegionReleaseRecord(upper)), true);

  for (const field of [
    "regionId", "regionGeneration", "runtimeDomain", "executionId",
    "executionSlot", "executionGeneration", "loanId"
  ]) {
    for (const invalid of [max + 1, Infinity, NaN, -0, 1.5, -1, 0, 1n]) {
      assert.throws(
        () => stateRegionProvenance({...vectors.borrow, [field]: invalid}),
        undefined,
        `unsafe or non-numeric identity accepted: ${field}=${String(invalid)}`
      );
    }
  }

  const symbolic = {
    contractVersion: "1.0",
    regionBinding: "inventory",
    executionBinding: "current-logical-execution",
    generationFence: true,
    loanId: max,
    place: "inventory.stock",
    kind: "write",
    action: "borrow"
  };
  assert.equal(stateRegionRequirement(symbolic).loanId, max);
  for (const invalid of [max + 1, Infinity, NaN, 0, -1, 1.5, 1n]) {
    assert.throws(() => stateRegionRequirement({...symbolic, loanId: invalid}));
  }
});


test("proxy property get traps cannot run during provenance normalization", () => {
  const base = {...vectors.borrow};
  let getCalls = 0;
  const proxy = new Proxy(base, {
    get() {
      getCalls++;
      throw new Error("untrusted runtime provenance getter executed");
    }
  });
  const frozen = stateRegionProvenance(proxy);
  assert.equal(getCalls, 0);
  assert.equal(frozen.executionId, base.executionId);
  assert.equal(Object.isFrozen(frozen), true);
  assert.equal(stateRegionAuthorizesRelease(frozen, vectors.validRelease), true);
  assert.equal(getCalls, 0);

  const requirement = {
    contractVersion: "1.0",
    regionBinding: "inventory",
    executionBinding: "current-logical-execution",
    generationFence: true,
    loanId: 501,
    place: "inventory.stock",
    kind: "write",
    action: "borrow"
  };
  const symbolic = new Proxy(requirement, {
    get() {
      getCalls++;
      throw new Error("untrusted compiler requirement getter executed");
    }
  });
  const checked = stateRegionRequirement(symbolic);
  assert.equal(getCalls, 0);
  assert.equal(checked.loanId, requirement.loanId);
  assert.equal(Object.isFrozen(checked), true);
  assert.equal(stateRegionRequirementAuthorizesRelease(
    checked, {...checked, action: "release"}), true);
  assert.equal(getCalls, 0);
});

test("descriptor snapshot refuses hidden authority without invoking value reads", () => {
  let getCalls = 0;
  const target = {...vectors.borrow};
  Object.defineProperty(target, "hostMemory", {
    value: new ArrayBuffer(16), enumerable: false, configurable: true
  });
  const proxy = new Proxy(target, {
    get() {
      getCalls++;
      throw new Error("provenance get trap executed");
    }
  });
  assert.throws(() => stateRegionProvenance(proxy),
    /unknown state-region provenance field/);
  assert.equal(getCalls, 0);

  const req = {
    contractVersion: "1.0",
    regionBinding: "inventory",
    executionBinding: "current-logical-execution",
    generationFence: true,
    loanId: 501,
    place: "inventory.stock",
    kind: "read",
    action: "borrow",
    executionId: 42
  };
  assert.throws(() => stateRegionRequirement(new Proxy(req, {
    get() {
      getCalls++;
      throw new Error("requirement get trap executed");
    }
  })), /must not contain executionId/);
  assert.equal(getCalls, 0);
});
