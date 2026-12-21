# DressApp — Evergreen Dependencies & External Monitoring Inventory

> **Purpose.** Complete reference of every dependency, container base image, external AI model, third-party API, store policy, and developer tool in DressApp that receives updates outside this repository.
>
> **Automated Weekly Audit:** [`.github/workflows/weekly-dependency-audit.yml`](../.github/workflows/weekly-dependency-audit.yml) runs automatically every **Monday at 07:17 UTC** (and on manual `workflow_dispatch`) to audit Python packages, JS/TS workspaces, agent skills, and Docker/filesystem CVEs.

---

## Update Policy & Cadence

- **Schedule:** Automated checks run weekly (Monday `07:17 UTC`); manual external checks (VPS OS, AI model deprecations, store deadlines) follow the [Weekly Audit Runbook](#8-weekly-audit-runbook).
- **Security-First Triage:** `CRITICAL` and `HIGH` CVEs on auth/crypto/runtime packages take immediate priority (`security-scan.yml` blocks `CRITICAL` on `main`).
- **Coupled Pin Hygiene:** Never bump tightly coupled dependencies independently (notably `transformers` ↔ `huggingface_hub`, `torch` CPU wheel index, `expo` ↔ `react-native` ↔ `typescript`).

---

## 1. Infrastructure, Docker Base Images & Host OS

| Component | Source / Manifest | Current Pin / Spec | Weekly Check |
|---|---|---|---|
| **MongoDB** | [`deploy/docker-compose.yml`](../deploy/docker-compose.yml) | `mongo:7` | Docker Hub `mongo:7` patch tags & security advisories |
| **Backend Python Base** | [`deploy/Dockerfile.backend`](../deploy/Dockerfile.backend) | `python:3.11-slim` + Debian `apt` libs (`libglib2.0-0`, `libgomp1`, `libjpeg62-turbo`, `libpng16-16`, `libgl1`, `ca-certificates`, `curl`, `tini`) | Docker Hub `python:3.11-slim` & Trivy image scan |
| **Frontend Build Base** | [`deploy/Dockerfile.frontend`](../deploy/Dockerfile.frontend) | `node:22-bookworm-slim` | Docker Hub `node:22-bookworm-slim` / Node 22 LTS releases |
| **Frontend Runtime** | [`deploy/Dockerfile.frontend`](../deploy/Dockerfile.frontend) | `nginx:1.30-alpine` | Docker Hub `nginx` stable/mainline tags & Trivy image scan *(1.30 EOL ~Apr 2027; `node:22` EOL Apr 30, 2027; `mongo:7` EOL Aug 31, 2027; `python:3.11` EOL Oct 31, 2027)* |
| **Reverse Proxy / TLS** | [`deploy/docker-compose.yml`](../deploy/docker-compose.yml) | `caddy:2-alpine` (Let's Encrypt ACME) | Docker Hub `caddy:2-alpine` & TLS cert renewal health |
| **Parked Eyes Container** | [`inference-server/eyes/Dockerfile`](../inference-server/eyes/Dockerfile) | `debian:bookworm-slim`, `python:3.11-slim-bookworm`, `ggml-org/llama.cpp` (`master`) | Check only when re-enabling Compose `profiles: ["eyes"]` |
| **Hetzner CPX32 VPS OS** | [`CONCRETE_FACTS.md`](../CONCRETE_FACTS.md) | Ubuntu 26.04 LTS (resolute) (`178.105.144.142`), Docker Engine & Compose plugin, OpenSSH | `apt update -qq && apt list --upgradable` + `docker version` via SSH |

---

## 2. Backend Python Packages

Manifests:
- [`backend/requirements.txt`](../backend/requirements.txt)
- [`backend/requirements-ml.txt`](../backend/requirements-ml.txt)
- [`backend/requirements-tryon3d.txt`](../backend/requirements-tryon3d.txt)
- [`deploy/Dockerfile.backend`](../deploy/Dockerfile.backend)
- [`inference-server/eyes/requirements.txt`](../inference-server/eyes/requirements.txt) *(parked)*
- [`inference-server/eyes/training/requirements-train.txt`](../inference-server/eyes/training/requirements-train.txt) *(manual CI training)*

### Key Pinned Groups

| Group | Pinned Packages | Notes / Coupling Constraints |
|---|---|---|
| **Web / Core** | `fastapi==0.168.3`, `starlette==1.10.0`, `uvicorn==0.58.0`, `pydantic==2.14.4`, `pydantic_core==2.50.5`, `httpx==0.29.0`, `aiohttp==3.14.5`, `APScheduler==3.11.3`, `python-multipart==0.0.34`, `websockets==17.4`, `uvloop==0.24.0` | Keep `fastapi` and `starlette` mutually compatible (`fastapi==0.168.3` requires `starlette>=1.6.0`) |
| **Database & Storage** | `motor==3.7.1`, `pymongo==4.20.3`, `aioboto3==13.3.0` | `motor==3.7.1` requires `pymongo<5.0,>=4.9`; hold `aioboto3==13.3.0` (`15.5.0` forces `multidict<7.0`, reintroducing `6.7.1` CVEs); `aioboto3` resolves `boto3`/`botocore`/`s3transfer` (Cloudflare R2 S3) |
| **Auth & Security (High Priority)** | `cryptography==51.0.1`, `PyJWT==2.15.1`, `bcrypt==5.1.0`, `passlib==1.9.6`, `certifi==2026.11.20`, `urllib3==2.8.0`, `requests==2.34.2`, `google-auth==2.63.5`, `google-auth-oauthlib==1.5.0` | Prioritize CVEs on `cryptography`, `PyJWT`, `urllib3`, `requests` |
| **AI / External SDKs** | `google-genai==3.9.0`, `google-ai-generativelanguage==0.12.1`, `google-api-python-client==2.204.1`, `openai==3.68.0`, `stripe==17.1.0`, `resend==2.59.0`, `pywebpush==2.5.0`, `pypdf==7.4.2`, `beautifulsoup4==4.15.0` | `google-genai==3.9.0` drives all production Gemini calls and requires `tenacity<9.2.0` (`9.1.4` held) |
| **Local ML / Vision / 3D** | `torch==2.15.0`, `torchvision==0.29.2`, `transformers==5.27.1`, `huggingface_hub==2.7.0`, `tokenizers==0.23.3`, `safetensors==0.8.0`, `accelerate==1.16.0`, `peft==0.22.0`, `rembg==2.0.91`, `onnxruntime==1.32.0`, `opencv-python-headless==5.1.0.95`, `scikit-image==0.26.0`, `scikit-learn==1.6.1`, `scipy==1.17.1`, `numpy==2.4.4`, `pillow==13.0.0`, `trimesh==5.2.5` | **Hard coupling:** `transformers==5.27.1` requires `huggingface_hub<3.0,>=2.4.0`, `tokenizers<0.24.0,>=0.23.1`, and `safetensors>=0.8.0` — always test & bump together (`5.5.4` broke on `>=1.12`). `torch`/`torchvision` must use the CPU-only wheel index in `Dockerfile.backend`. Hold `scikit-learn==1.6.1` (ANSUR II joblib model), `rembg==2.0.91` (`2.0.92+` requires `>=3.12`), and `numpy==2.4.4`/`scipy==1.17.1` (`Dockerfile.backend` uses `python:3.11-slim`, while latest releases require `>=3.12`). `trimesh==5.2.5` is pinned in `Dockerfile.backend`, `requirements-tryon3d.txt`, and root `requirements.txt`. |
| **Dev / QA** | `pytest==9.2.0`, `mypy==2.4.1`, `flake8==7.5.0`, `black==26.12.0`, `isort==9.0.2` | Check `pyproject.toml`/CI compatibility before major bumps |
| **Parked Eyes & Training** | `inference-server/eyes/requirements.txt` (`fastapi==0.115.6`, `huggingface_hub==0.27.0`), `inference-server/eyes/training/requirements-train.txt` (`bitsandbytes`, `trl`, `datasets`, `runpod`, `paramiko`) | Only active when `eyes` profile or LoRA training workflows run |

---

## 3. JavaScript / TypeScript Workspaces & Browser Extension

### Monorepo & Shared Packages
- **Root ([`package.json`](../package.json)):** `yarn@1.22.22`, Turborepo (`npx turbo`), `lightningcss@1.30.1`, and security `resolutions` (`cross-spawn`, `proxy-addr`, `shell-quote`, `websocket-driver`, `node-forge`, `body-parser`, `compression`, `follow-redirects`, `http-proxy-middleware`, `launch-editor`, `underscore`, `qs`, `terser`, `fast-uri`, `source-map-js`).
- **Shared Packages:**
  - [`packages/api-client/package.json`](../packages/api-client/package.json): `axios@^1.22.0`
  - [`packages/i18n/package.json`](../packages/i18n/package.json): `i18next@^27.2.12`, `react-i18next@^18.0.3`
  - [`packages/types/package.json`](../packages/types/package.json): `zod@^3.24.4` *(held on v3 alongside `@expo/cli`)*

### Web App ([`apps/web/package.json`](../apps/web/package.json))
- **Core & State:** `react@^19.0.0`, `react-dom@^19.0.0`, `react-router-dom@^7.18.7`, `zustand@^5.0.15`, `axios@^1.22.0`, `zod@^3.24.4`
- **3D & Visualization:** `three@^0.187.0`, `@react-three/fiber@^9.6.1`, `@react-three/drei@^10.7.7`, `three-stdlib@^2.36.1`, `recharts@^3.10.1`, `framer-motion@^15.0.1`, `swiper@^14.2.0`, `html2canvas@^1.4.1`, `html5-qrcode@^2.3.8`
- **UI & Payments:** `tailwindcss@^3.4.17`, `@radix-ui/react-*` primitives, `lucide-react@^1.91.0`, `sonner@^2.0.3`, `bootstrap@^5.3.9`, `react-bootstrap@^2.10.10`, `vaul@^1.1.2`, `cmdk@^1.1.1`, `next-themes@^0.4.6`, `@paypal/react-paypal-js@^9.1.1`
- **Build / Test / Lint:** `@craco/craco@^7.1.0`, `react-scripts@5.0.1` *(legacy CRA — Vite migration required to clear remaining transitive webpack/postcss/svgo advisories)*, `eslint@^9.39.5` *(held on 9.x until `eslint-plugin-react` supports ESLint 10)*, `eslint-plugin-react-hooks@5.2.0` *(v7 adds React Compiler `react-hooks/refs` errors during CRA builds)*, `@playwright/test@^1.66.0`, `puppeteer@^26.1.0`, `@testing-library/react@^16.3.3`
- **External CDN Assets ([`apps/web/public/index.html`](../apps/web/public/index.html), [`apps/web/src/index.css`](../apps/web/src/index.css)):**
  - Font Awesome `6.7.2` (`cdnjs.cloudflare.com`, SRI-pinned)
  - Bootstrap Icons `1.13.1` (`cdn.jsdelivr.net`, SRI-pinned)
  - Google Fonts (`Manrope`, `Playfair Display`, `Plus Jakarta Sans`, `Heebo`, `Assistant`, `Cairo`, `Rubik`)

### Mobile App ([`apps/mobile/package.json`](../apps/mobile/package.json), [`app.json`](../apps/mobile/app.json), [`eas.json`](../apps/mobile/eas.json))
- **Core SDK (Coupled):** `expo@~58.1.4`, `react-native@0.88.2`, `react@19.3.0`, `expo-*` suite (`expo-asset`, `expo-camera`, `expo-notifications`, `expo-secure-store`, `expo-updates`, etc.), `react-native-reanimated@4.7.1`, `react-native-worklets@0.13.3`, `react-native-screens@~4.31.0`, `react-native-safe-area-context@~5.11.1`, `react-native-svg@15.16.0`, `react-native-webview@14.0.1`, `@react-navigation/*@^7.x`, `@siteed/sherpa-onnx.rn@1.3.1` *(held for `patch-package` ABI patch)*
- **Pre-release / Nightly Watch (High Drift Risk):** `nativewind@5.0.0-preview.2`, `react-native-css@0.0.0-nightly.5ce6396`, `tailwindcss@^4.0.0`
- **TypeScript & CLI:** `typescript@~5.8.3` *(keep aligned with Expo SDK; do **not** jump to TypeScript `7.0.x` until Expo SDK officially supports it)*, EAS CLI `>= 12.0.0`

### Android TWA ([`apps/android-twa/package.json`](../apps/android-twa/package.json), [`build.gradle`](../apps/android-twa/build.gradle))
- `@bubblewrap/cli@^1.28.1`, Android Gradle Plugin `8.9.1`, Gradle wrapper

### Chrome Extension ([`chrome-extension/package.json`](../chrome-extension/package.json), [`manifest.json`](../chrome-extension/manifest.json))
- `react@^18.3.1`, `react-dom@^18.3.1`, `vite@^8.4.2`, `@crxjs/vite-plugin@^3.0.0`, `tailwindcss@^3.4.17`, `lucide-react@^1.91.0`, Manifest V3 spec

---

## 4. CI/CD Workflows & Security Scanners

| Workflow | Actions / Runners to Track |
|---|---|
| [`.github/workflows/security-scan.yml`](../.github/workflows/security-scan.yml) | `actions/checkout` (`v7.0.1` SHA-pinned), `gitleaks/gitleaks-action` (`v3.0.0` SHA-pinned), `aquasecurity/trivy-action` (`v0.36.0` SHA-pinned), `github/codeql-action/upload-sarif` (`v4.39.5` SHA-pinned) |
| [`.github/workflows/eyes-finetune.yml`](../.github/workflows/eyes-finetune.yml) | `actions/checkout@v4`, `actions/setup-python@v5`, `actions/upload-artifact@v4`, `actions/download-artifact@v4`, `softprops/action-gh-release@v2`, `ubuntu-latest` |
| [`.github/workflows/train-lora-runpod.yml`](../.github/workflows/train-lora-runpod.yml) | `actions/checkout@v4`, `actions/setup-python@v5`, `ubuntu-latest` |
| [`.github/workflows/weekly-dependency-audit.yml`](../.github/workflows/weekly-dependency-audit.yml) | Scheduled weekly evergreen audit (`actions/checkout`, `actions/setup-python@v5`, `actions/setup-node@v4`, `aquasecurity/trivy-action`, `actions/upload-artifact@v4`, `actions/download-artifact@v4`) |

---

## 5. External AI / ML Models & Weights

Configured in [`backend/app/config.py`](../backend/app/config.py) and [`CONCRETE_FACTS.md`](../CONCRETE_FACTS.md):

- **Google Gemini (Critical — monitor Google deprecation dates):**
  - `gemini-3.5-flash-lite` (Stylist Brain, Garment Vision, Crop, Detection, and API key health checks across all tiers)
  - `gemini-3.6-flash` (Heavy extraction & grounded pipelines: `garment_assistant`, `receipt_ingestion`, `size_chart_service`, `vision_verifier`, `analyze_mass_catalog` primary, `trend_scout` grounded search)
  - `gemini-3.8-flash-tts` (Native Stylist TTS via env-overridable `GEMINI_TTS_MODEL`; promotional paid rates double **Jan 1, 2027** — set `GEMINI_TTS_MODEL=gemini-3.8-flash-lite-tts` in `deploy/.env` if spend exceeds budget)
  - `gemini-3.1-flash-lite-image` (Nano Banana photo reconstruction & editing — active GA in Google AI Studio; Vertex AI earliest retirement window tracked as June 28, 2027+, evaluate successor in Q2 2027)
- **RunPod Image Generation:** `flux.2-klein-4b`
- **Hugging Face / Local Vision Weights:**
  - `sayeed99/segformer-b3-fashion` (primary clothing parser)
  - `mattmdjaga/segformer_b2_clothes` (secondary `HF_SAM_MODEL`)
  - `patrickjohncyh/fashion-clip` (closet & marketplace embeddings)
  - `ZhengPeng7/BiRefNet` / `rembg` (`isnet-general-use`, `u2netp`)
- **Speech / Audio Models:** Piper TTS (`en_US-ryan-medium`), mobile Sherpa-ONNX offline voice models
- **Parked Self-Hosted VLM / Training Bases:** `ggml-org/Qwen2.5-VL-3B-Instruct-GGUF`, `google/gemma-4-e4b-it`, `google/gemma-4-e2b-it`

---

## 6. External APIs, Cloud Services & Store Platforms

- **Google Cloud / Workspace:** Gemini (`generativelanguage`) API, Google OAuth 2.0, Google Calendar API, Google Translate API
- **Payments:** PayPal Live & Sandbox REST API + Webhooks, Atzmai Sachir (`externalapi.atzmai.botlee.com`), Stripe (legacy)
- **Infra & Utility APIs:** Cloudflare R2 (S3 API), OpenWeatherMap API, Resend Email API, RunPod Serverless API, Web Push / VAPID standards
- **Store & Extension Policies:**
  - **Google Play Console:** Target Android API level / Android 15–16 edge-to-edge & R8 requirements (enforced in [`withGooglePlayRequirements.js`](../apps/mobile/plugins/withGooglePlayRequirements.js)); upcoming deadlines: **Jan 27, 2027** (sensitive-permission declarations), **Feb 1, 2027** (16 KB memory page-size ELF alignment for native `.so` binaries), **Aug 2027** (Android 17 / API 37).
  - **Apple App Store Connect:** Minimum Xcode / iOS SDK submission deadlines — **April 2027** requires **Xcode 27 / iOS 27 SDK** + `UIScene` lifecycle (**Expo SDK 58** migration completed in `5c20c7f`; remaining step is verifying an EAS Xcode 27 production iOS build).
  - **Chrome Web Store:** Manifest V3 policy changes & retailer DOM/URL drift across ~300+ retail hosts in [`chrome-extension/manifest.json`](../chrome-extension/manifest.json)

---

## 7. Agent Skills & Developer CLIs

- **Installed External Agent Skills ([`skills-lock.json`](../skills-lock.json)):**
  - `CloudAI-X/threejs-skills` (`threejs-animation`, `threejs-performance`, `threejs-shaders`)
  - `MengTo/Skills` (`3d-cloth-material`)
  - `microsoft/playwright-cli` (`playwright-cli`)
  - `mattpocock/skills` (engineering/productivity skill suite)
- **Developer & Release CLIs:** Node.js, Yarn (`1.22.22`), Turborepo, `eas-cli`, `@bubblewrap/cli`, `gh`, `docker` / `docker compose`, `trivy`

---

## 8. Weekly Audit Runbook

### Automated (GitHub Actions)
[`.github/workflows/weekly-dependency-audit.yml`](../.github/workflows/weekly-dependency-audit.yml) runs every Monday at `07:17 UTC` and:
1. Audits Python dependencies (`pip-audit` + PyPI latest version comparison & coupling flags).
2. Audits JS/TS workspaces (`yarn outdated` / `yarn audit --level high` across `apps/web`, `apps/mobile`, `chrome-extension`, `npm outdated` in `apps/android-twa`) and agent skills (`npx skills check`).
3. Scans the repository filesystem and production Docker base images (`mongo:7`, `python:3.11-slim`, `node:22-bookworm-slim`, `nginx:1.30-alpine`, `caddy:2-alpine`) with Trivy (`CRITICAL,HIGH`).
4. Publishes a combined report artifact, Job Summary, and updates/opens the rolling **`Weekly Evergreen Dependency & Security Audit`** GitHub issue.

### Manual Weekly Checks (Outside CI)
- **Hetzner VPS OS & Docker:**
  ```powershell
  wsl ssh root@178.105.144.142 "apt update -qq && apt list --upgradable && docker version --format '{{.Server.Version}}'"
  ```
- **Expo SDK Health (local):**
  ```powershell
  cd apps/mobile; npx expo-doctor; npx expo install --check
  ```
- **External Policies & Models:** Review Google Gemini model deprecation notices (`gemini-3.5-flash-lite`, `gemini-3.6-flash`, `gemini-3.8-flash-tts` Jan 1, 2027 2× rate increase), PayPal/Atzmai webhook advisories, Expo SDK release notes, and Google Play (Feb 1, 2027 16 KB `.so` alignment) / Apple App Store (April 2027 Xcode 27) SDK deadline announcements.
