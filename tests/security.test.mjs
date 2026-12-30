import test from "node:test";
import assert from "node:assert/strict";
import {
  createSequenceLockStore,
  getEvaluatedThreads,
  hasPrototypePollutionKey,
  validateExtractedPayload
} from "../src/engine.mjs";
import handler from "../api/index.mjs";

function createMockRes() {
  const headers = {};
  let body = "";
  return {
    statusCode: 200,
    headers,
    setHeader(k, v) { headers[k.toLowerCase()] = v; },
    end(chunk = "") { body += chunk; },
    get json() { return JSON.parse(body); }
  };
}

test("getEvaluatedThreads validates 2 clean threads and quarantines 1 malformed LLM output", () => {
  const data = getEvaluatedThreads();
  assert.equal(data.items.length, 3);
  assert.equal(data.items.filter((t) => t.valid).length, 2);
  assert.equal(data.items.filter((t) => !t.valid).length, 1);
});

test("validateExtractedPayload rejects string optOut and invalid CRM stage enum", () => {
  const bad = validateExtractedPayload({
    intent: "NOT_INTERESTED",
    optOut: "yes",
    crmStage: "SUPER_HOT",
    pauseSequence: false
  });
  assert.equal(bad.valid, false);
  assert.equal(bad.verdict, "SCHEMA_REJECTED");
});

test("sequence lock store blocks parallel LinkedIn step with HTTP 409 after Duo Inbox reply", () => {
  const store = createSequenceLockStore();
  const key = "prospect_am_99214_amanda_moore_opentech";

  const step1 = store.apply(key, "email");
  assert.equal(step1.status, 200);
  assert.equal(step1.state, "STEP_1_SENT");

  const reply = store.apply(key, "reply");
  assert.equal(reply.status, 200);
  assert.equal(reply.state, "PAUSED_ON_REPLY");

  const blocked = store.apply(key, "linkedin");
  assert.equal(blocked.status, 409);
  assert.equal(blocked.badge, "GUARD");
});

test("hasPrototypePollutionKey rejects __proto__ payloads", () => {
  const malicious = JSON.parse('{"prospectKey":"abc_12345","action":"email","__proto__":{"x":1}}');
  assert.equal(hasPrototypePollutionKey(malicious), true);
  assert.equal(hasPrototypePollutionKey({ prospectKey: "abc_12345", action: "email" }), false);
});

test("API handler enforces security headers and blocks prototype pollution", async () => {
  const res = createMockRes();
  const malicious = JSON.parse('{"prospectKey":"abc_12345","action":"email","__proto__":{"x":1}}');
  await handler(
    { method: "POST", url: "/api/sequence/action", headers: {}, body: malicious, socket: { remoteAddress: "127.0.0.1" } },
    res
  );
  assert.equal(res.statusCode, 400);
  assert.equal(res.headers["x-frame-options"], "DENY");
  assert.equal(res.headers["x-content-type-options"], "nosniff");
  assert.ok(res.headers["strict-transport-security"]);
});
