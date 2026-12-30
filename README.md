# Amplemarket Duo Inbox Schema Guard & Sequence Engine

Deterministic LLM email-thread schema validator, atomic multichannel sequence deduplication lock, and CRM/Elasticsearch sync health console designed for Amplemarket.

## Features
- **Duo Inbox Schema Guard (`/api/threads`, `/api/threads/validate`):** Enforces strict enum, boolean, RFC email, and opt-out safety invariants on LLM thread extractions before writing to Salesforce or HubSpot.
- **Multichannel Deduplication Lock (`/api/sequence/action`):** Atomic prospect lock that returns `HTTP 409 Conflict` to parallel LinkedIn, WhatsApp, or dialer workers the moment a reply arrives in Duo Inbox.
- **CRM & Index Sync Feed (`/api/sync`):** Tracks validated Salesforce/HubSpot writes and sub-45ms Elasticsearch indexing.
- **Security Controls:** Strict CSP, HSTS, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, payload size caps, rate limiting, and prototype-pollution rejection.

## Local Run & Tests
```bash
npm test
npm start
```
