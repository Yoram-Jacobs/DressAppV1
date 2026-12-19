# ADR-0028: Deepen `Campaigns` & `Admin` Analytics Modules

## Status
Accepted (Candidate 6 of Round 3 `architecture-review-20261219-192301.html`)

## Context
- `backend/app/api/v1/campaigns.py` (887L) embedded fashion-category matching, approved-expert checks, PayPal connection checks, and daily campaign fee math directly inside the router.
- `backend/app/api/v1/admin.py` (970L) embedded user-demographic normalization and conversion-funnel metrics aggregation directly inside the router.

## Decision
1. **New `backend/app/services/campaign_billing.py`**:
   - Centralizes `FASHION_CATEGORIES`, `is_fashion_category`, `is_approved_expert`, `calc_campaign_fee_cents`, and `check_paypal_connected`.
   - Rewired in `campaigns.py` with existing symbol aliases preserved.
2. **New `backend/app/services/admin_metrics.py`**:
   - Centralizes `normalize_user_demographics`, `compute_upload_completion_rate`, and `get_funnel_metrics`.
   - Rewired in `admin.py` (`-103` lines in router).

## Verification
- WSL `pytest`: `backend/tests/test_campaign_and_admin_modules.py`.
- Import check for `campaigns` and `admin` routers.
