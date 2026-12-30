const ALLOWED_INTENTS = new Set([
  "MEETING_REQUEST",
  "REFERRAL_OOO",
  "NOT_INTERESTED",
  "OBJECTION",
  "OOO"
]);

const ALLOWED_CRM_STAGES = new Set([
  "DEMO_REQUESTED",
  "QUALIFIED_REFERRAL",
  "NURTURE",
  "DO_NOT_CONTACT",
  "CLOSED_LOST"
]);

export const THREAD_SAMPLES = [
  {
    id: "THR-701",
    company: "dambase",
    prospect: "James Thomas · Head of Sales",
    signal: "OOO + Colleague Referral",
    channel: "Duo Inbox · Gmail",
    rawThread: `From: James Thomas <james@dambase.io>\n"Hey, I'm out until Jan 5. Loop in Sarah Chen (sarah@dambase.io), she owns our outbound tooling budget and is free Thursday."`,
    extracted: {
      intent: "REFERRAL_OOO",
      optOut: false,
      returnDate: "2027-01-05",
      referredContact: { name: "Sarah Chen", email: "sarah@dambase.io" },
      crmStage: "QUALIFIED_REFERRAL",
      pauseSequence: true
    }
  },
  {
    id: "THR-702",
    company: "Pusstrip",
    prospect: "Michael Clark · Sales Manager",
    signal: "Malformed Opt-Out Payload",
    channel: "Duo Inbox · Outlook 365",
    rawThread: `From: Michael Clark <mclark@pusstrip.com>\n"Not interested right now, please remove me from this sequence and don't email again."`,
    extracted: {
      intent: "NOT_INTERESTED",
      optOut: "yes_please",
      crmStage: "SUPER_HOT_LEAD",
      pauseSequence: false
    }
  },
  {
    id: "THR-703",
    company: "Opentech",
    prospect: "Amanda Moore · CTO",
    signal: "Reviewed competitor on G2",
    channel: "Duo Inbox · Gmail",
    rawThread: `From: Amanda Moore <amanda@opentech.dev>\n"Good timing, we just reviewed your competitor on G2. Can your team send security docs and a Thursday 2pm ET slot?"`,
    extracted: {
      intent: "MEETING_REQUEST",
      optOut: false,
      requestedAssets: ["security_docs"],
      crmStage: "DEMO_REQUESTED",
      pauseSequence: true
    }
  }
];

export const SYNC_FEED = [
  {
    prospect: "Amanda Moore (Opentech, CTO)",
    signal: "Reviewed competitor on G2 -> Positive Reply",
    crm: "Salesforce",
    latency: "34 ms",
    verdict: "Synced",
    ok: true
  },
  {
    prospect: "James Thomas (dambase, Head of Sales)",
    signal: "OOO + Colleague Referral (sarah@dambase.io)",
    crm: "HubSpot",
    latency: "41 ms",
    verdict: "Referral Created",
    ok: true
  },
  {
    prospect: "Michael Clark (Pusstrip, Sales Mgr)",
    signal: "Hallucinated stage 'SUPER_HOT_LEAD' + string optOut",
    crm: "Salesforce",
    latency: "Blocked pre-write",
    verdict: "Quarantined",
    ok: false
  }
];

export function hasPrototypePollutionKey(obj) {
  if (!obj || typeof obj !== "object") return false;
  for (const key of Object.keys(obj)) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") {
      return true;
    }
    if (typeof obj[key] === "object" && obj[key] !== null) {
      if (hasPrototypePollutionKey(obj[key])) return true;
    }
  }
  return false;
}

export function validateExtractedPayload(payload) {
  if (!payload || typeof payload !== "object") {
    return {
      valid: false,
      verdict: "SCHEMA_REJECTED",
      checks: [{ label: "Payload must be a JSON object", pass: false }]
    };
  }

  const checks = [];

  const intentOk = typeof payload.intent === "string" && ALLOWED_INTENTS.has(payload.intent);
  const stageOk = typeof payload.crmStage === "string" && ALLOWED_CRM_STAGES.has(payload.crmStage);
  checks.push({
    label: stageOk
      ? `Enum check (intent=${payload.intent}, crmStage=${payload.crmStage})`
      : `CRM Stage enum check ('${payload.crmStage}' is not a valid CRM stage)`,
    pass: intentOk && stageOk
  });

  const optOutBool = typeof payload.optOut === "boolean";
  checks.push({
    label: optOutBool
      ? `Boolean type check on optOut (${payload.optOut})`
      : `Boolean type check on optOut (got ${typeof payload.optOut} '${payload.optOut}')`,
    pass: optOutBool
  });

  const pauseOk =
    typeof payload.pauseSequence === "boolean" &&
    ((payload.optOut === true || payload.intent === "NOT_INTERESTED" || payload.intent === "REFERRAL_OOO" || payload.intent === "MEETING_REQUEST")
      ? payload.pauseSequence === true
      : true);
  checks.push({
    label: pauseOk
      ? "Safety invariant: reply/opt-out sets pauseSequence=true"
      : "Safety invariant failed: opt-out/NOT_INTERESTED MUST set pauseSequence=true",
    pass: pauseOk
  });

  if (payload.referredContact) {
    const emailValid =
      typeof payload.referredContact.email === "string" &&
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.referredContact.email);
    checks.push({
      label: emailValid
        ? `RFC email format (${payload.referredContact.email})`
        : "RFC email format check failed on referredContact.email",
      pass: emailValid
    });
  }

  const valid = checks.every((c) => c.pass);
  return {
    valid,
    verdict: valid ? "VALID_SCHEMA" : "SCHEMA_REJECTED",
    checks
  };
}

export function getEvaluatedThreads() {
  return {
    metrics: {
      threadsNormalized: 12840,
      malformedCaught: 14,
      duplicateStepsBlocked: 37,
      passRatePct: 99.89
    },
    items: THREAD_SAMPLES.map((t) => {
      const result = validateExtractedPayload(t.extracted);
      return {
        ...t,
        verdict: result.verdict,
        valid: result.valid,
        checks: result.checks
      };
    })
  };
}

export function createSequenceLockStore() {
  const states = new Map();

  return {
    apply(prospectKey, action) {
      if (typeof prospectKey !== "string" || !/^[a-zA-Z0-9_\-]{6,96}$/.test(prospectKey)) {
        throw new Error("Invalid prospectKey format.");
      }
      const current = states.get(prospectKey) || "ACTIVE";

      if (action === "reset") {
        states.set(prospectKey, "ACTIVE");
        return {
          status: 200,
          state: "ACTIVE",
          badge: "INFO",
          message: "Sequence state reset to ACTIVE."
        };
      }

      if (action === "email") {
        if (current === "PAUSED_ON_REPLY") {
          return {
            status: 409,
            state: "PAUSED_ON_REPLY",
            badge: "GUARD",
            message: "HTTP 409 Conflict: Email step blocked because prospect already replied in Duo Inbox."
          };
        }
        states.set(prospectKey, "STEP_1_SENT");
        return {
          status: 200,
          state: "STEP_1_SENT",
          badge: "OK",
          message: `Email Step 1 dispatched via Gmail. Distributed prospect lock registered for ${prospectKey}.`
        };
      }

      if (action === "reply") {
        states.set(prospectKey, "PAUSED_ON_REPLY");
        return {
          status: 200,
          state: "PAUSED_ON_REPLY",
          badge: "OK",
          message: "Duo Inbox ingested positive reply -> atomic Postgres lock set to PAUSED_ON_REPLY across all channels."
        };
      }

      if (action === "linkedin") {
        if (current === "PAUSED_ON_REPLY") {
          return {
            status: 409,
            state: "PAUSED_ON_REPLY",
            badge: "GUARD",
            message: `HTTP 409 Conflict: Parallel LinkedIn DM worker blocked by atomic lock on ${prospectKey}. Zero duplicate outreach sent.`
          };
        }
        states.set(prospectKey, "LINKEDIN_SENT");
        return {
          status: 200,
          state: "LINKEDIN_SENT",
          badge: "OK",
          message: "LinkedIn Step 2 dispatched (no reply received yet)."
        };
      }

      throw new Error("Unsupported action. Use email, reply, linkedin, or reset.");
    }
  };
}
