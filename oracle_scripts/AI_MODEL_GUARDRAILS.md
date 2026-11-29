# AI Model & Developer Guardrails — CarePulse OPD & Global CarePulse

**MANDATORY READ FOR ALL AI CODING MODELS (Claude, Gemini, GPT, Cursor, Copilot) AND DEVELOPERS.**
Violating any rule below can break live production voice integrations and Oracle APEX schemas.

---

## 1. Zero-Touch Zone: `girish_opd_api` & `GIRISH_*` Objects

You MUST **NEVER** modify, alter, drop, rename, or add breaking parameters to:

1. **Oracle ORDS Module `girish_opd_api`** (`/ords/nov_2026_batch/girish_opd_api/v1/*`)
   - Do not overwrite, delete, or change existing handlers in `girish_opd_api`.
   - Do not require `branch_id`, `state_id`, `city_id`, or `GBR_*` fields on any `girish_opd_api` endpoint.
2. **Oracle Tables Prefixed `GIRISH_*`** (e.g. `GIRISH_PATIENTS`, `GIRISH_DOCTORS`, `GIRISH_DEPARTMENTS`, `GIRISH_SLOTS`, `GIRISH_SLOT_TEMPLATES`, `GIRISH_APPOINTMENTS`, `GIRISH_PAYMENTS`, `GIRISH_TOKEN_QUEUE`, `GIRISH_DOCTOR_LEAVES`, `GIRISH_USERS`, `GIRISH_ROLES`, `GIRISH_PERMISSIONS`, etc.)
   - Zero `ALTER TABLE`, `DROP TABLE`, constraint changes, or trigger changes on `GIRISH_*` tables.
   - Zero foreign keys pointing *from* `GIRISH_*` to `GBR_*` or *from* `GBR_*` back into `GIRISH_*` with blocking `ON DELETE` constraints (avoid `ORA-02292`).
3. **Existing Oracle PL/SQL Procedures (`GIRISH_*`)**
   - Do not modify `GIRISH_BOOK_APPOINTMENT`, `GIRISH_CONFIRM_APPOINTMENT`, `GIRISH_CANCEL_APPOINTMENT`, `GIRISH_RECORD_PAYMENT`, `GIRISH_UPDATE_APPOINTMENT_OUTCOME`, or any other `GIRISH_*` procedure/function/package.
4. **7 Existing Voice Integrations & OIC Flows**
   - The 7 existing voice/OIC integrations call `girish_opd_api` and `GIRISH_*` procedures directly without branch/country/state/city context.
   - All existing `/api/ords/*` proxy routes and `OIC_PHASE_SPECS` (Phases 1–5) must continue working identically.
   - Any legacy/voice record without a `GBR_*` sidecar row MUST automatically fall back to the Headquarters branch (`IN-BLR-HQ`, `resolution = 'HQ_DEFAULT'`) in read-only `GBR_V_*` views and Express enrichment.

---

## 2. Where All Global & Multi-Branch Features MUST Live

All new multi-country, multi-state, multi-city, multi-branch, holiday, referral, and regional extensions MUST use the isolated sidecar namespace:

- **Oracle Table / View / Procedure Prefix**: `GBR_` ONLY
  - Examples: `GBR_COUNTRIES`, `GBR_STATES`, `GBR_CITIES`, `GBR_BRANCHES`, `GBR_BRANCH_DEPARTMENTS`, `GBR_DOCTOR_BRANCHES`, `GBR_SLOT_BRANCH`, `GBR_APPT_BRANCH`, `GBR_PATIENT_PROFILE`, `GBR_PAYMENT_BRANCH`, `GBR_BRANCH_HOLIDAYS`, `GBR_BRANCH_REFERRALS`, `GBR_V_*`, `GBR_*` procedures.
- **Oracle ORDS Module**: `girish_global_api` ONLY (`/ords/nov_2026_batch/girish_global_api/v1/*`)
  - All new global REST endpoints belong exclusively in `girish_global_api`.
- **Express Backend Routes**: `/api/global/*` ONLY (`server.ts` + `server/globalStore.ts` + `data/global_sidecar.json`).
- **Oracle SQL Scripts**:
  - Add new incremental, idempotent scripts (`19_*.sql`, `20_*.sql`, ...) under `oracle_scripts/` and matching cleanup scripts under `oracle_scripts/rollback/`.
  - Never edit historical `03_*` through `15_*` scripts to alter `girish_opd_api` behavior.

---

## 3. Git Branch Safety

- This repository uses separate GitHub branches (`main` for the core/voice-safe baseline and a separate feature/global branch for multi-branch enhancements).
- Never force-push (`git push --force`), rebase away branch history, or merge unverified `GIRISH_*` schema changes into `main`.

---

## 4. Verification Checklist Before Any Commit

1. Confirm zero modifications to `girish_opd_api` module templates/handlers.
2. Confirm zero `ALTER` / `REPLACE` statements on `GIRISH_*` tables or `GIRISH_*` PL/SQL procedures.
3. Confirm unlinked appointments/slots/payments resolve cleanly to `HQ_DEFAULT`.
4. Run unit tests (`npx --yes tsx --test src/utils/globalBranch.test.ts`) and build checks (`npm run lint && npm run build`).
