# ADR-0010: Deep Credit Ledger & Deletion of Shallow Forwarding Modules

* **Status:** Accepted
* **Date:** 2026-12-19
* **Context:** [CONTEXT.md](../../CONTEXT.md), [ADR-0001](0001-domain-driven-restructuring.md)

## Context

Four shallow forwarding modules (`quota_manager.py` 10 L, `token_meter.py` 23 L, `pricing.py` 60 L, and `billing_service.py` 138 L) sat in front of `backend/app/services/credit_manager.py`. Routers and background services had to know internal pool names (`free_daily_quota`, `nano_banana_monthly`), manually wire `make_insufficient_credits_exception`, and issue pool-specific refunds. Three live bugs hid in `backend/app/api/v1/ai_credits.py`: missing trial imports (`NameError`), `rollover` passing a `user` dict instead of `user["id"]`, and `POST /ai-credits/use` directly mutating `u_model.spend_credits` and `credit_buckets` in the router.

## Decision

1. **Delete the 4 Shallow Forwarding Modules:**
   - Removed `quota_manager.py`, `token_meter.py`, `pricing.py`, and `billing_service.py`.
   - Absorbed `FREE_CLOSET_LIMIT`, `demote_user_to_free_plan`, `restore_plan_demotion_items`, and `apply_credit_rollover` directly into `backend/app/services/credit_manager.py`.

2. **Deep `charge_credits()` → `CreditChargeReceipt` Interface:**
   - `charge_credits(db, user, cost=1, operation="ai_operation", *, raise_on_insufficient=True)` encapsulates tier resolution, generative vs analytical pool selection, token-usage logging, and HTTP 402 shaping.
   - Returns a scoped `CreditChargeReceipt` whose `await receipt.refund(amount=None)` refunds strictly to the exact pool charged (including decrementing `nano_banana_monthly` for Free generative calls), clamps against over-refunds, and acts as a safe no-op for unlimited `subscription` operations.
   - Migrated all backend routers and services (`daily_proposals.py`, `search_stats.py`, `stylist.py`, `ingestion.py`, `scheduler.py`, `dpp_receipts.py`, `items.py`, `sizes.py`, `suitcase.py`, `users.py`, `payment_checkout.py`, `subscription_notifications.py`) to `credit_manager`.

3. **Fix All 3 Live `ai_credits.py` Bugs:**
   - Routed `POST /ai-credits/use` through `credit_manager.spend_user_credit_buckets(...)`.
   - Fixed `POST /ai-credits/rollover` to call `apply_credit_rollover(user["id"])`.
   - Imported `start_pro_trial`, `start_business_trial`, and `check_trial_expiration` from `credit_manager`.

## Consequences

- **Positive:** Eliminates 4 shallow forwarding modules and stops internal credit pool names from leaking across router seams.
- **Positive:** Partial/full refund clamping and pool fidelity live in one tested `CreditChargeReceipt` implementation.
- **Positive:** Fixes three latent runtime bugs in `/ai-credits/use`, `/ai-credits/rollover`, and `/ai-credits/trial/*`.
- **Trade-off:** `deduct_user_credits` and `refund_user_credits` remain on `credit_manager.py` as internal/compat entry points backing `charge_credits` and `CreditChargeReceipt`.
