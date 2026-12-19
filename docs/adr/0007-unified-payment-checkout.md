# ADR-0007: Unified PaymentCheckout Module & Gateway Seams

* **Status:** Accepted
* **Date:** 2026-12-19
* **Context:** [CONTEXT.md](file:///C:/DressApp_AG/CONTEXT.md), [ADR-0001](0001-domain-driven-restructuring.md)

## Context

Hosted payment initiation, webhook token minting, mock-ID rejection, capture locking, and idempotent fulfillment were previously duplicated across six creation paths and six capture paths spanning `payments.py`, `atzmai.py`, `ai_credits.py`, and `campaigns.py`. This created circular router-to-router imports (`atzmai.py` importing fulfillment helpers from `ai_credits.py`, `payments.py`, and `campaigns.py`, while `payments.py` imported `trigger_success_email` back from `atzmai.py`) and live drift (`AdsManager` `$25` pack 422, duplicate fee math, uncached FX fetches ignoring non-USD recurring/Bit currencies, hardcoded `language="he"`, and synthetic `ncp_end_*` auto-captures on prepaid campaigns).

## Decision

1. **Single Deep `PaymentCheckout` Module (`backend/app/services/payment_checkout.py`):**
   - Owns the full **`CheckoutSession`** lifecycle: hosted link creation, per-session webhook token minting, mock-ID enforcement, atomic capture locking, authenticated webhook dispatch, idempotent fulfillment across all checkout kinds (`subscription`, `ai_credits`, `ad_topup`, `marketplace`, `campaign_submit`, `campaign_extend`, `campaign_daily`), and subscription cancellation.
   - HTTP routers (`payments.py`, `atzmai.py`, `ai_credits.py`, `campaigns.py`) are thin adapters over `PaymentCheckout` with zero cross-router imports.

2. **Two-Adapter Gateway Seams (`PaymentGateway` & `PayoutGateway`):**
   - **`AtzmaiGatewayAdapter`** handles all platform and marketplace buyer checkouts (subscriptions, AI credits, ad top-ups, marketplace buy/rent, expert campaigns).
   - **`PayPalPayoutsAdapter`** handles marketplace seller payouts (recording `PENDING_MANUAL` on missing credentials or payout failure without rolling back capture).
   - **Fee-exempt donation shipping** remains on PayPal Orders v2 in `transactions.py` (DressApp's 7% platform fee does not apply to donations).
   - **`InMemoryGatewayAdapter` & `InMemoryPayoutAdapter`** provide deterministic test seams directly at `PaymentCheckout`'s interface.

3. **Provider-Agnostic Routes & Clean Persistence:**
   - Membership subscriptions move from `/api/v1/paypal/subscribe*` to `/api/v1/subscriptions` (`POST /`, `POST /{subscription_id}/capture`, `POST /cancel`), because all active clients use the Free plan and share `@dressapp/api-client`.
   - Delete the retired `POST /api/v1/atzmai/topup` 400 stub (retaining `GET /api/v1/atzmai/topup/{id}` and `POST /api/v1/atzmai/webhook`).
   - Stop dual-writing `paypal_order_id` on new Atzmai documents; add sparse unique indexes on `atzmai_payment_id` (and partial string unique index on `transactions.atzmai.payment_id`) while preserving fallback reads for historical `paypal_order_id` records.

4. **Drift Remediation:**
   - Align ad credit top-up packs with `AdsManager.jsx` dollar amounts (`$10` / `$25` / `$50` / `$100` / `custom`).
   - Unify marketplace fee calculation in `fees.compute_fees` and drop hardcoded Stripe processing copy on fee breakdowns.
   - Cache FX-to-ILS rates for 1 hour in `atzmai_client.py`, convert all non-ILS currencies for one-time, recurring, and Bit links, and derive checkout language from user locale (`he` vs `en`).
   - Remove fake `ncp_end_*` auto-captures in `campaign_service.bill_ended_campaign` (campaigns are prepaid upfront), restore `campaignApi.listMyCampaigns`, and remove the stale PayPal email gate in `MyCampaigns.jsx`.

## Consequences

- **Positive:** One module and one test surface own idempotent checkout, webhook auth, replay protection, and seller payout fallback.
- **Positive:** Circular imports between HTTP routers are eliminated.
- **Positive:** Active checkout bugs (`$25` pack 422, fake campaign end captures, uncached FX, hardcoded Hebrew checkout) are resolved at their single source of truth.
- **Trade-off:** Historical `paypal_order_id` read fallbacks stay in query `$or` clauses until legacy records are migrated or archived.
