---
description: Write user guides and technical docs that are unambiguous, structured, and easy to follow.
---

When the user invokes this workflow, you must follow these instructions:

## Instructions
1. **Thorough Investigation**: Conduct a deep investigation of all the files in the given directories and subdirectories (`C:\DressApp_AG` and `D:\ai\Emergent\Appendix\docs`) before crafting or updating the user manual.
2. **Comprehensive Coverage**: Ensure the manual covers all major DressApp capabilities, details, and requirements, including:
   - System Overview & Tech Stack (FARM stack, python dependencies, React SPA).
   - Ingestion Pipeline & Garment Editor (Camera, file upload, in-browser dHash/SHA-256 duplicate checks, NDJSON streaming review, category-aware dynamic re-refinement, digital receipts import, AI Visual Quality Checker, generative Image Completion for occlusions/cutoffs, full AI Studio Reconstruction, and Conversational Re-analyse AI Prompt Box with Nano Banana inpainting/editing).
   - Digital Product Passport (DPP) scanner and verified badge panel.
   - Conversational AI Stylist & STT/TTS pipelines (local Gemma4 edge, Gemini Flash fallback, client Web Speech, and mobile offline Piper ONNX).
   - Profile & Preferences page (physical metrics, style rules, AI configuration, Google Calendar, location services, and language setup).
   - Wardrobe Insights (Closet worth, Cost-Per-Wear formula, efficiency leaderboard, and Recharts composition graphs).
   - Outfit Planner (`DressMeShuffler` 6-carousel wardrobe builder inside AI Stylist's **Outfit Planner** tab with Separates vs. Full-Body mode, optional Outerwear/Accessories switches, Dress Code/Tag/Today's Calendar/Weather filters, AI `Auto` scout with rationale, live `evaluateOutfitAestheticsClient` conflict warnings & 1-tap slot replacement, mobile 5-slot `OutfitPlannerView` with slot locking & swap picker, and `OutfitPlannerPane` with edge-to-edge avatar, dual-canvas outerwear stacking, interactive 2D garments routing, Harmony badge, descriptive titles, Share, and compatibility metrics).
   - 3D Try-On Dressing Room & Standalone 3D View (`DressingRoom3D`, `AvatarMesh3D`, `GarmentMesh3D`, client-side parametric photo-silhouette 3D builders across apparel/footwear/bags/headwear/gloves/belts/accessories, canonical `avatar_female_1.glb` / `avatar_male_1.glb` morph-field transfer & peripheral skin retraction, multi-POV item-group texture compositing & single-photo back fabric synthesis, GPU `onBeforeCompile` collar/lapel fold & weave shader, 9-layer physical render hierarchy, heeled footwear elevation, contextual Hood/Collar/Bandana & conflict highlight toggles, standalone `3D View` mode from `ItemDetail` skipping avatar GLB download, WebGL context-loss recovery, and mobile WebView `DressingRoom3DModal` → `/embed/3d-tryon` with 2D fallback).
   - Suitcase Assistant (packing lists, context/weather curation, refinement chat, and autosave).
   - Scheduler & Push Reminder (APScheduler cron, pywebpush client keys, fallback generators, and i18n logs).
   - Marketplace & circular economy (resale, rental tariff, swap Proposals, donations, PayPal Checkout, 7% fee, and transactionsStore caching).
   - Admin Panel Dashboard (Overview financials, downstream liveness checks, user credentials, and active listings toggle).
   - Expected Results, Troubleshooting, and Limitations.
3. **Structured Format**: Adhere strictly to the requested documentation outline structure (Overview, Prerequisites, Step-by-Step, Expected Results, Troubleshooting, Limitations) using direct, simple language without jargon.
