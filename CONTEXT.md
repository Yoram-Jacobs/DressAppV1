# DressApp Domain Context

This document defines the core domains, bounded contexts, and glossary of terminology for the DressApp repository, ensuring consistent naming conventions across the backend services and React frontend stores.

---

## Bounded Contexts

DressApp is structured into five distinct domain boundaries:

```mermaid
graph TD
    UserContext[User & Quota Context] --> ClosetContext[Closet & Ingestion Context]
    ClosetContext --> StylistContext[AI Stylist Context]
    ClosetContext --> MarketContext[Marketplace Context]
    MarketContext --> PaymentContext[Billing & Credits Context]
    ExpertContext[Experts & Campaigns Context] --> PaymentContext
```

### 1. User & Quota Context
* **Responsibility:** User profiles, preferences (e.g., physical sizing), and subscription tier limits (150 garments ceiling for free tier, custom invite referral tracking).
* **Key Components:** [`schemas.py:User`](backend/app/models/schemas.py), [`credit_manager.py`](backend/app/services/credit_manager.py) ([ADR-0010](docs/adr/0010-deep-credit-ledger.md)).

### 2. Closet & Ingestion Context
* **Responsibility:** Adding garments, background matting (`rembg`), clothing category segmentation (`SegFormer`), DPP QR parsing, conversational re-analysis (The Eyes via on-premise `Qwen2.5-VL-3B-Instruct`, see [ADR-0005](docs/adr/0005-eyes-vision-model-migration-qwen2-5-vl.md)), and generative inpainting/editing via Nano Banana (`gemini-3.1-flash-lite-image`).
* **Key Components:** [`clothing_parser.py`](backend/app/services/clothing_parser.py), [`background_matting.py`](backend/app/services/background_matting.py), [`dpp_parser.py`](backend/app/services/dpp_parser.py), [`gemini_image_service.py`](backend/app/services/gemini_image_service.py).

### 3. AI Stylist & Audio Context
* **Responsibility:** Outfit generation, conversational text/voice interfaces (Deepgram STT/TTS, local Piper), weather-based rules, daily proposal persistence/lookup with single-pass aesthetic evaluation, pure frontend outfit composition, and Google Calendar event integration (see [ADR-0011](docs/adr/0011-daily-proposal-and-outfit-composition.md)). All cross-platform localization (Web, Mobile, Backend, including daily proposal fallbacks) resolves through the canonical `packages/i18n/` store (see [ADR-0008](docs/adr/0008-single-canonical-i18n-tree.md)).
* **Key Components:** [`daily_proposal_service.py`](backend/app/services/daily_proposal_service.py), [`outfitComposition.js`](apps/web/src/lib/outfitComposition.js), [`shufflerUIStore.js`](apps/web/src/lib/shufflerUIStore.js), [`gemini_stylist.py`](backend/app/services/gemini_stylist.py), [`outfit_composer.py`](backend/app/services/outfit_composer.py), [`calendar_service.py`](backend/app/services/calendar_service.py), [`i18n.py`](backend/app/services/i18n.py).

### 4. Marketplace Context
* **Responsibility:** Swap & sell listings, geo-fenced search queries, item listings, backend-authoritative privacy-safe fit matching (see [ADR-0009](docs/adr/0009-backend-authoritative-fit-matching.md)), port-injected Style Sandbox outfit completion with shared Web/Mobile 4-slot sandbox model (see [ADR-0012](docs/adr/0012-outfit-completion-and-sandbox-model.md)), and secure transaction workflows.
* **Key Components:** [`listings.py`](backend/app/api/v1/listings.py), [`marketplace_search.py`](backend/app/services/marketplace_search.py), [`fit_matching.py`](backend/app/services/fit_matching.py), [`fitPresenter.js`](packages/api-client/src/fitPresenter.js), [`outfit_completion_service.py`](backend/app/services/outfit_completion_service.py), [`sandboxModel.js`](packages/api-client/src/sandboxModel.js).

### 5. Experts & Advertising Campaigns Context
* **Responsibility:** Directory of vetted tailors/stylists, self-serve promo campaign management, performance reports, and daily $1.00 USD ad ticker placement.
* **Key Components:** [`campaign_service.py`](backend/app/services/campaign_service.py), [`professional_matcher.py`](backend/app/services/professional_matcher.py).

### 6. Billing, Credits & Payments Context
* **Responsibility:** Processing checkout sessions, Atzmai Sachir hosted links/recurring billing, PayPal seller payouts and fee-exempt donation shipping, credit balance ledger, and invoice management (see [ADR-0007](docs/adr/0007-unified-payment-checkout.md)).
* **Key Components:** [`payment_checkout.py`](backend/app/services/payment_checkout.py), [`atzmai_client.py`](backend/app/services/atzmai_client.py), [`paypal_client.py`](backend/app/services/paypal_client.py), [`fees.py`](backend/app/services/fees.py), [`credit_manager.py`](backend/app/services/credit_manager.py).

### 7. Trend Scout & Autonomous Fashion Intelligence Context
* **Responsibility:** Multi-channel global/domestic trend discovery across 7 channels (Local News, Runway, Street Style, Sustainability, Influencers, Vintage, Care & Repairs), anti-commerce/anti-paywall verification, demographic ranking, multi-lingual Gemini localization across 13 locales, and 1-tap "Style with My Closet" AI Stylist handoff.
* **Key Components:** [`trend_scout.py`](backend/app/services/trend_scout.py), [`trends.py`](backend/app/api/v1/trends.py), `trend_reports` collection.

---

## Glossary of Terms

| Term | Domain | Definition |
| --- | --- | --- |
| **Garment / Closet Item** | Closet | A unique article of clothing owned by a user, cataloged with 20+ attributes (season, material, fit, color, etc.) and a background-removed image cutout. |
| **Ingestion Pipeline** | Closet | The automated pipeline that segments multiple clothes from a photo, applies matting, and auto-attributes them via Gemini. |
| **The Eyes** | Closet / Vision | The multimodal vision assistant powered on-premise by `Qwen2.5-VL-3B-Instruct` that analyzes garment photos, extracts 20+ localized attributes, and guides re-analysis. |
| **Nano Banana** | Vision / Inpainting | Generative image editing service powered by `gemini-3.1-flash-lite-image` for object removal, hole completion, and catalog reconstruction. |
| **DPP (Digital Product Passport)**| Closet | Standard-compliant product metadata (fabric composition, brand traceability, care instructions) parsed from QR codes. |
| **Stylist Session** | Stylist | An active chat session (text or voice) where outfit recommendations are tailored to the user's local weather and calendar events. |
| **Listing** | Marketplace | A closet item designated by a user for sale, trade, or donation on the community feed. |
| **FitMatching / FitMatchResult** | Marketplace | The backend-authoritative module (`fit_matching.py`) and privacy-safe verdict schema (`listing.fit_match`) evaluating body measurements, label fallback (`<= 0.5` numeric tolerance), and accessory exemption, formatted on Web & Mobile via `@dressapp/api-client`'s thin `fitPresenter.js` ([ADR-0009](docs/adr/0009-backend-authoritative-fit-matching.md)). |
| **OutfitCompletionService / CompletionPorts** | Marketplace / Stylist | The port-injected deep backend module (`outfit_completion_service.py`) owning Style Sandbox / Complete-the-Outfit centroid scoring, RAG filtering, weather/stylist orchestration, aesthetic repair, and shortfall refunds behind an explicit `CompletionPorts` seam ([ADR-0012](docs/adr/0012-outfit-completion-and-sandbox-model.md)). |
| **SandboxModel** | Marketplace / Shared | The pure, zero-dependency module (`packages/api-client/src/sandboxModel.js`) owning 4-slot category bucketing, manual/completed avatar pieces maps, color extraction, save/request payloads, and 3D handoff shaping for both Web (`StyleSandbox.jsx`) and Mobile (`StyleSandboxModal.tsx`) ([ADR-0012](docs/adr/0012-outfit-completion-and-sandbox-model.md)). |
| **Ad Campaign** | Experts | A self-serve advertisement set up by an expert stylist or business, billing daily via PayPal for home feed ad placement. |
| **Credits** | Billing | Pre-purchased virtual currency used to pay for premium stylist actions (such as high-quality outfit generation or Nano Banana image inpainting). |
| **CreditLedger / CreditChargeReceipt** | Billing / Quota | The deep module (`credit_manager.py`) owning tier resolution, pool selection, bucket spending, 402 shaping, and scoped full/partial refunds via `charge_credits()` → `receipt.refund()` ([ADR-0010](docs/adr/0010-deep-credit-ledger.md)). |
| **Canonical i18n Store** | Shared / Platform | The single locale module (`packages/i18n/` — `languages.json` and 13 `locales/*.json` files) consumed by Web, Mobile, and Backend via thin platform adapters ([ADR-0008](docs/adr/0008-single-canonical-i18n-tree.md)). |
| **PaymentCheckout** | Billing | The deep module (`payment_checkout.py`) coordinating hosted checkout initiation, webhook auth, capture locking, idempotent fulfillment, and seller payouts behind gateway and payout ports. |
| **CheckoutSession** | Billing | A pending or settled hosted payment record linking a DressApp domain action (subscription, credit pack, ad top-up, marketplace purchase, or expert campaign) to an external gateway payment reference and webhook token. |
| **GarmentVisuals** | Closet / Visuals | The deep module (`garment_visuals.py`) managing decoding, matting, fallback recovery, compression, and thumbnailing. |
| **Cutout / Clean Image** | Closet / Visuals | An isolated, transparent PNG asset (`clean_image_url`) guaranteed to have zero background for seamless layering on avatars and canvases. |
| **Transparency Invariant** | Closet / Visuals | Architectural rule enforcing that all inpainting and clean assets store transparent PNGs without background bonding boxes. |
| **StylingContext** | Stylist | The deep module (`styling_context.py`) synthesizing multi-modal grounding (wardrobe, sizing, weather, calendar, i18next) for all styling workflows. |
| **DailyProposalService** | Stylist | The deep backend module (`daily_proposal_service.py`) owning proposal lookup, script/language mismatch checks, legacy description upgrades, canonical persistence with single-pass `aesthetic_evaluation`, and generation across `daily_proposals.py`, `outfits.py`, and `scheduler.py` ([ADR-0011](docs/adr/0011-daily-proposal-and-outfit-composition.md)). |
| **OutfitComposition** | Stylist / Frontend | The pure, framework-free module (`apps/web/src/lib/outfitComposition.js`) owning slot normalization, piece hydration, `proposalToOutfit`, swap/layer mutations, candidate filtering, and canonical save/update payload builders across `Stylist.jsx`, `DressMeShuffler.jsx`, and `OutfitPlannerPane.jsx` ([ADR-0011](docs/adr/0011-daily-proposal-and-outfit-composition.md)). |
| **MobileClosetRepository** | Mobile / Store | The deep module (`closetRepository.ts`) managing offline AsyncStorage hydration, SWR background revalidation, optimistic mutations, and instant slot summaries. |
| **Trend Scout / Fashion Scout** | Trend Scout | Autonomous fashion intelligence pipeline discovering, parsing, and ranking curated trend cards across 7 distinct channels for Men and Women. |
| **Heuristic Shield** | Trend Scout / Safety | Verification engine (`_verify_trend_card`) that eliminates commercial links, shopping carts, paywalls, and broken images before cards enter the database. |
| **Style with My Closet** | Trend Scout / Stylist | 1-Tap bridge converting trend card aesthetics (silhouette, drape, color scheme) into immediate AI Stylist outfit proposals from the user's existing closet. |
| **Dynamic 3D Avatar** | Avatar / Try-On | Interactive WebGL 3D human body stage (`DynamicAvatar.jsx`) rendering realistic MB-Lab male (`avatar_male_1.glb`) and female (`avatar_female_1.glb`) meshes in a `200 x 450` orthographic canvas, morphing dynamically with user measurements and 8 Monk skin tones. |
| **Hybrid Garment Fitter** | Avatar / Try-On | Two-tier coordinate fitting engine (`closetGarmentFitter.js` & `AvatarViewer2D.jsx`) that maps both pre-fitted starter garments and arbitrary user closet cutouts onto the 3D avatar's outstretched arms, torso, A-stance legs, and spread feet. |
| **GarmentLengthProfile** | Avatar / 3D | Pure zero-`three` leaf module (`apps/web/src/lib/garmentLengthProfile.js`) owning multilingual length/cut/headwear regexes, `HEM_LANDMARKS`, `resolveGarmentLength`, and `extractApparelSilhouetteProfile` (breaks the `garmentSilhouette.js ↔ garmentBuilder3D.js` cycle; re-exported from `garmentBuilder3D.js`) ([ADR-0013](docs/adr/0013-unify-garment-stage-and-embed-bridge.md)). |
| **GarmentStageNormalizer** | Avatar / Try-On | Pure module (`apps/web/src/lib/garmentStageNormalizer.js`) centralizing `resolveStageGarmentSlot` (6 anatomical safety guards), `isOuterMidLayerDoc`, `resolvePieceImageUrl`, `normalizeAvatarViewerGarments`, and `normalizeOutfitPiecePreviewSlots` after deleting the shallow `AvatarViewer.jsx` wrapper ([ADR-0013](docs/adr/0013-unify-garment-stage-and-embed-bridge.md)). |
| **EmbedBridge** | Shared / WebView | Isomorphic Web↔Mobile embed protocol (`packages/api-client/src/embedBridge.js`) plus thin Web (`useEmbedBridgeReceiver.js`) and Mobile (`useEmbedBridgeWebView.ts`) hooks and an in-memory test adapter unifying `/embed/3d-tryon` and `/embed/avatar-stage` ([ADR-0013](docs/adr/0013-unify-garment-stage-and-embed-bridge.md)). |
| **SuitcaseService / SuitcasePorts** | Suitcase / Travel | The deep backend module (`backend/app/services/suitcase_service.py`) and pure safety/parsing leaf (`suitcase_safety.py`) owning trip packing, safety RAG caching, atomic item swaps (clearing stale `aesthetic_evaluation`), and persistence behind injectable `SuitcasePorts` ([ADR-0014](docs/adr/0014-deepen-suitcase-packing.md)). |
| **SuitcaseModel** | Suitcase / Shared | Pure, zero-dependency module (`packages/api-client/src/suitcaseModel.js`) unifying canonical taxonomy grouping, modesty/safety separation, welcome messages, missing-item extraction, 2D/3D outfit mapping, formatting, payload builders, and item swaps for Web & Mobile ([ADR-0014](docs/adr/0014-deepen-suitcase-packing.md)). |
| **Shared OutfitComposition & OutfitAesthetics** | Stylist / Shared | Cross-platform pure modules (`packages/api-client/src/outfitComposition.js` and `outfitAesthetics.js`) owning multilingual `resolveGarmentSlot`, `replaceOutfitPiece` (with `lockedItemIds`), LRU-cached/in-flight-deduplicated `createOutfitEvaluationClient`, and `presentOutfitAestheticNotice` for both Web and Mobile ([ADR-0015](docs/adr/0015-shared-outfit-aesthetics-and-composition.md)). |
| **SizeChartService / BodySizing** | Shopping / Sizing | Deep backend `SizeChartService` (`backend/app/services/size_chart_service.py`, developer-fixed `gemini-3.5-flash`) with pure `size_chart_matcher.py` and `body_sizing.py` modules behind injectable `SizeChartPorts`, enforcing Vision-first priority and accurate charge-on-success billing ([ADR-0016](docs/adr/0016-extract-size-chart-and-body-sizing.md)). |
| **GarmentAssistantService / ClosetItemLifecycle** | Closet / Ingestion | Deep backend `GarmentAssistantService` (`backend/app/services/garment_assistant.py`, developer-fixed `gemini-3.5-flash`) with atomic ADR-0010 `CreditChargeReceipt.refund()` and clean HTTP `402` propagation, paired with `closet_item_lifecycle.py` (`save_closet_item_document`) breaking the `ingestion.py -> items.py` router-to-router import ([ADR-0017](docs/adr/0017-deepen-closet-lifecycle-and-assistant.md)). |
| **Shared GarmentTaxonomy & GarmentFormModel** | Closet / Shared | Pure, zero-DOM/RN modules in `packages/api-client/src/` (`unicodeMatch.js`, `taxonomy.js`, `garmentFormModel.js`) unifying the merged `PATTERN_OPTIONS` union (`polka_dot` → `polka`), 23 currencies, `resolveDefaultGarmentSource`, `getDefaultCurrency`, hydration, and dirty-diff patching behind thin Web/Mobile shims ([ADR-0018](docs/adr/0018-unify-garment-taxonomy-and-form-model.md)). |
| **OutfitGuardrails** | Stylist | Pure acyclic backend module (`backend/app/services/outfit_guardrails.py`) centralizing slot normalization, image picking, deduplication, waistcoat stripping, completeness, thermal outerwear layering, and single-pass `reconcile_outfit_narrative` (4× → 1×), while finishing `DailyProposalService.update_daily_proposal_doc` ([ADR-0019](docs/adr/0019-collapse-outfit-guardrails.md)). |
| **GoogleIdentity** | Auth / Platform | Canonical module (`backend/app/services/google_identity.py`) unifying non-destructive Userinfo + People profile merging (`build_profile_merge_patch`), off-loop `refresh_credentials_async`, and single-pass `userinfo`/`extended_profile` forwarding into `CalendarService.persist_tokens_for_user` ([ADR-0020](docs/adr/0020-consolidate-google-identity.md)). |
| **HelpCatalog / WikiLoader** | Shared / Platform | Canonical help topic catalog and cached fallback-aware loader (`packages/api-client/src/helpCatalog.js`) backed by `/api/v1/wiki/{lang}/{topic}` after deleting dead `HelpMenu.tsx` and the 10.22 MB `bundledWiki.ts` ([ADR-0021](docs/adr/0021-canonical-help-catalog-and-wiki-trim.md)). |
| **StylistSession** | Stylist / Shared | Headless, zero-DOM/RN session store and helpers (`packages/api-client/src/stylistSession.js`) unifying cached sessions, in-flight deduplication, optimistic rollback, EN/HE/AR `isFallbackStylistReply` (fixing the Arabic typo), and HTTP `402` `classifyStylistError` across Web and Mobile ([ADR-0022](docs/adr/0022-headless-stylist-session.md)). |
| **DuplicateDetection** | Closet / Shared | Pure, zero-DOM/RN duplicate matcher (`packages/api-client/src/duplicateDetection.js`) unifying backend-matched thresholds, colour gate, strict no-colour fallback, intra-batch SHA-256 + closet preflight matching, and `thumbnail_data_url \|\| clean_image_url \|\| null` thumbnailing across Web and Mobile ([ADR-0023](docs/adr/0023-unify-duplicate-detection.md)). |
| **ListingCatalog / TransactionLifecycle** | Marketplace | Pure backend modules (`backend/app/services/listing_catalog.py`, `transaction_lifecycle.py`) extracting category synonyms, haversine/geo filtering, browse sanitization, query building, action URLs, snapshot loading, and transition guards from `listings.py` and `transactions.py` ([ADR-0024](docs/adr/0024-deepen-marketplace-listings-and-transactions.md)). |
| **ReceiptIngestion / ClosetRepairRunner** | Closet / Ingestion | Backend modules (`backend/app/services/receipt_ingestion.py`, `closet_repair_runner.py`) enforcing developer-fixed `gemini-3.5-flash`, invalid-key fallback, URL sanitization, retail referers, and hash-repair projections/summaries ([ADR-0025](docs/adr/0025-extract-receipt-ingestion-and-repair-runner.md)). |
| **VisionLexicons** | Closet / Vision | Pure zero-I/O static multilingual dictionaries (`backend/app/services/vision/lexicons.py`) extracted verbatim from `vision/validation.py` (`6,043 → 5,395` lines) and re-exported by reference ([ADR-0026](docs/adr/0026-extract-vision-lexicons.md)). |
| **ClosetStoreCore** | Closet / Shared | Pure, zero-DOM/RN SWR freshness constants, optimistic CRUD reducers, incremental sync merger, and slot-summary helper (`packages/api-client/src/closetStoreCore.js`), preserving Mobile's ADR-0004 `closetRepository` ([ADR-0027](docs/adr/0027-shared-closet-store-core.md)). |
| **CampaignBilling / AdminMetrics** | Experts / Admin | Backend modules (`backend/app/services/campaign_billing.py`, `admin_metrics.py`) extracting fashion-category checks, expert/PayPal guards, daily fee math, demographic normalization, and funnel metrics from `campaigns.py` and `admin.py` ([ADR-0028](docs/adr/0028-deepen-campaigns-and-admin-analytics.md)). |
