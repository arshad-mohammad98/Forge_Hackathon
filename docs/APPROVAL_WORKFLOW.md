# CampusGuard Module M5 — Human-in-the-Loop Approval Workflow

> **Purpose:** Guarantee mandatory human administrator review and explicit decision accountability before any AI-suggested defensive recommendation is authorized in CampusGuard.  
> **Non-Execution Guardrail:** Recording an approval creates an immutable authorization audit record; M5 **never** runs automated firewall blocks, user suspensions, password resets, or outbound emails.

---

## 1. Server-Controlled Recommendation Catalog

Proposals are instantiated strictly from the predefined allowlisted catalog in `backend/app/ai/analyst_llm.py` (`RECOMMENDATION_CATALOG`). External LLMs can suggest ordering from `CATALOG_KEYS` only; raw arbitrary text commands are rejected:

1. `review_related_incidents` — Review related incidents
2. `verify_with_department` — Verify the reported communication with the relevant institutional department
3. `prepare_awareness_announcement` — Prepare an awareness announcement
4. `notify_affected_reporters` — Notify affected reporters
5. `recommend_account_safety` — Recommend account safety guidance
6. `refer_indicators_it_review` — Refer suspicious indicators for IT review
7. `request_additional_evidence` — Request additional evidence
8. `escalate_security_review` — Escalate for authorized security review
9. `continue_monitoring` — Continue monitoring similar reports
10. `review_false_positives` — Review potential false positives

Each `ResponseRecommendation` record (`REC-YYYY-NNNN-V{version}-{idx}`) stores:
- Title, evidence-grounded explanation, and `supporting_evidence_refs` (`INC-...`, sanitized `dom:...`).
- `suggested_priority`, `expected_benefit`, `limitations`, and `is_execution_advisory=true`.
- Lifecycle status (`draft`, `pending`, `approved`, `rejected`, `revision_requested`), `decision_version`, and submission/decision timestamps.

---

## 2. Recommendation & Approval State Machine

```text
  [Investigation Created / Regenerated]
                  │
                  ▼  (Recommendations generated as `draft`)
           [Draft review]
                  │
                  │ POST /api/admin/investigations/{id}/recommendations/submit
                  ▼  (Blocked 409 if investigation is outdated)
          [Pending approval] ◄─────── (Updated after regeneration / resubmission)
            │      │       │
   approve  │      │ reject│       request-revision
            ▼      ▼       ▼
      Approved  Rejected  Revision requested
```

### Integrity & Concurrency Controls (`backend/app/services/approval_service.py`)
- **Explicit Confirmation (`confirm=true`):** Required by Pydantic (`ApprovalDecisionRequest`) and backed in `/app/approvals` by an accessible confirmation modal (`role="dialog"`).
- **Mandatory Rationale on Reject / Revision:** Rejecting or requesting revision requires a `reason` (`>= 5` characters); HTTP `422` is returned otherwise.
- **Evidence-Change Protection (`409 Conflict`):** If `investigation.is_outdated` is `true` or `recommendation.investigation_version != investigation.version`, approving is rejected with HTTP `409`, requiring administrators to regenerate the brief and review fresh evidence first.
- **Optimistic Compare-And-Swap + DB Unique Sequence:**
  - `decide_recommendation` uses PostgreSQL `SELECT ... FOR UPDATE` (when on PostgreSQL), verifies `expected_decision_version`, performs an atomic conditional `UPDATE response_recommendations SET ... WHERE id=:id AND decision_version=:expected AND approval_status='pending'`, and inserts into `approval_decisions` with `UniqueConstraint("recommendation_id", "decision_seq", name="uq_approval_rec_decision_seq")`.
  - Simultaneous duplicate submissions fail deterministically with HTTP `409 Conflict` and roll back cleanly.

---

## 3. Approval Queue Endpoints & UI (`/app/approvals`)

| Endpoint | Method | Purpose |
| --- | :--- | :--- |
| `/api/admin/approvals` | `GET` | List queued items filtered by tab (`pending \| approved \| rejected \| revision_requested \| all`), priority, and search + per-tab counts |
| `/api/admin/approvals/{id}` | `GET` | Detailed view with full separated investigation evidence and review ledger |
| `/api/admin/approvals/{id}/approve` | `POST` | Record explicit administrator authorization (`confirm=true`) |
| `/api/admin/approvals/{id}/reject` | `POST` | Reject proposed action with required reason (`confirm=true`, `reason >= 5 chars`) |
| `/api/admin/approvals/{id}/request-revision` | `POST` | Return action for revision with required feedback (`confirm=true`, `reason >= 5 chars`) |

Every item in `/app/approvals` displays creation/submission timestamps, evidence summary, supporting refs, review decision history, and direct navigation back to:
- **Investigation brief** (`/app/ai-analyst?investigation=...`)
- **Original incident** (`/app/incidents/[id]`)
- **Threat graph** (`/app/threat-graph`)
- **Audit history** (`/app/audit-logs`)

---

## 4. Atomic Audit Logging & Privacy Hygiene

Every consequential M5 event records an immutable `audit_logs` row inside the same database transaction (zero raw incident text, emails, phones, credentials, or LLM prompts):
- `investigation.created`
- `investigation.evidence_changed`
- `investigation.regenerated`
- `recommendation.created`
- `recommendation.approved`
- `recommendation.rejected`
- `recommendation.revision_requested`

User account erasure (`POST /api/privacy/erasure`) sets `created_by`, `submitted_by`, `decided_by`, and `reviewer_id` to `NULL` (`reviewer_name="Erased User"`) and scrubs personal tokens from retained `investigation_evidence` summaries without breaking institutional audit trails.

- **Measured Decision Performance (`measure_m5_metrics.py`):**
  - Recommendation submission: **`45.51 ms`** (`11` SQL queries)
  - Approval decision transaction: **`65.05 ms`** (`14` SQL queries)
