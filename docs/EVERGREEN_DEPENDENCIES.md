# DressApp — Evergreen Dependencies & External Monitoring Inventory

> **Purpose.** Complete reference of every dependency, container base image, external AI model, third-party API, store policy, and developer tool in DressApp that receives updates outside this repository.
>
> **Automated Weekly Audit:** [`.github/workflows/weekly-dependency-audit.yml`](../.github/workflows/weekly-dependency-audit.yml) runs automatically every **Monday at 07:00 UTC** (and on manual `workflow_dispatch`) to audit Python packages, JS/TS workspaces, agent skills, and Docker/filesystem CVEs.

---

## Update Policy & Cadence

- **Schedule:** Automated checks run weekly (Monday `07:00 UTC`); manual external checks (VPS OS, AI model deprecations, store deadlines) follow the [Weekly Audit Runbook](#8-weekly-audit-runbook).
- **Security-First Triage:** `CRITICAL` and `HIGH` CVEs on auth/crypto/runtime packages take immediate priority (`security-scan.yml` blocks `CRITICAL` on `main`).
- **Coupled Pin Hygiene:** Never bump tightly coupled dependencies independently (notably `transformers` ↔ `huggingface_hub`, `torch` CPU wheel index, `expo` ↔ `react-native` ↔ `typescript`).

---

## 1. Infrastructure, Docker Base Images & Host OS

| Component | Source / Manifest | Current Pin / Spec | Weekly Check |
|---|---|---|---|
| **MongoDB** | [`deploy/docker-compose.yml`](../deploy/docker-compose.yml) | `mongo:7` | Docker Hub `mongo:7` patch tags & security advisories |
| **Backend Python Base** | [`deploy/Dockerfile.backend`](../deploy/Dockerfile.backend) | `python:3.11-slim` + Debian `apt` libs (`libglib2.0-0`, `libgomp1`, `libjpeg62-turbo`, `libpng16-16`, `libgl1`, `ca-certificates`, `curl`, `tini`) | Docker Hub `python:3.11-slim` & Trivy image scan |
| **Frontend Build Base** | [`deploy/Dockerfile.frontend`](../deploy/Dockerfile.frontend) | `node:22-bookworm-slim` | Docker Hub `node:22-bookworm-slim` / Node 22 LTS releases |
| **Frontend Runtime** | [`deploy/Dockerfile.frontend`](../deploy/Dockerfile.frontend) | `nginx:1.27-alpine` | Docker Hub `nginx` stable/mainline tags & Trivy image scan |
| **Reverse Proxy / TLS** | [`deploy/docker-compose.yml`](../deploy/docker-compose.yml) | `caddy:2-alpine` (Let's Encrypt ACME) | Docker Hub `caddy:2-alpine` & TLS cert renewal health |
| **Parked Eyes Container** | [`inference-server/eyes/Dockerfile`](../inference-server/eyes/Dockerfile) | `debian:bookworm-slim`, `python:3.11-slim-bookworm`, `ggml-org/llama.cpp` (`master`) | Check only when re-enabling Compose `profiles: ["eyes"]` |
| **Hetzner CPX32 VPS OS** | [`CONCRETE_FACTS.md`](../CONCRETE_FACTS.md) | Ubuntu 24.04 LTS (`178.105.144.142`), Docker Engine & Compose plugin, OpenSSH | `apt update -qq && apt list --upgradable` + `docker version` via SSH |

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
| **Web / Core** | `fastapi==0.110.1`, `starlette==0.37.2`, `uvicorn==0.32.0`, `pydantic==2.12.5`, `pydantic_core==2.41.5`, `httpx==0.28.1`, `aiohttp==3.13.5`, `APScheduler==3.11.2`, `python-multipart==0.0.12`, `websockets==16.0`, `uvloop==0.22.1` | Keep `fastapi` and `starlette` mutually compatible |
| **Database & Storage** | `motor==3.3.1`, `pymongo==4.5.0`, `aioboto3==13.3.0` | `aioboto3` resolves `boto3`/`botocore`/`s3transfer` (Cloudflare R2 S3) |
| **Auth & Security (High Priority)** | `cryptography==46.0.7`, `PyJWT==2.15.1`, `bcrypt==4.1.3`, `passlib==1.7.4`, `python-jose==3.5.0`, `certifi==2026.11.20`, `urllib3==2.6.3`, `requests==2.33.1`, `google-auth==2.49.1`, `google-auth-oauthlib==1.3.1` | Prioritize CVEs on `cryptography`, `PyJWT`, `python-jose`, `urllib3`, `requests` |
| **AI / External SDKs** | `google-genai==2.4.0`, `google-ai-generativelanguage==0.6.15`, `google-api-python-client==2.194.0`, `openai==1.99.9`, `stripe==15.0.1`, `resend==2.29.0`, `pywebpush==1.14.0`, `pypdf==5.3.0`, `beautifulsoup4==4.12.3` | `google-genai` drives all production Gemini chat/vision/image calls |
| **Local ML / Vision / 3D** | `torch==2.6.0`, `torchvision==0.21.0`, `transformers==5.5.4`, `huggingface_hub==1.11.0`, `tokenizers==0.22.2`, `safetensors==0.5.2`, `accelerate==1.13.0`, `peft==0.19.1`, `rembg==2.0.60`, `onnxruntime==1.19.2`, `opencv-python-headless==4.13.0.92`, `scikit-image==0.26.0`, `scikit-learn==1.6.1`, `scipy==1.17.1`, `numpy==2.4.4`, `pillow==13.0.0`, `trimesh==5.2.0` | **Hard coupling:** `transformers==5.5.4` imports `is_offline_mode`, removed in `huggingface_hub>=1.12` — always test & bump together. `torch`/`torchvision` must use the CPU-only wheel index in `Dockerfile.backend`. `trimesh==5.2.0` is pinned in both `Dockerfile.backend` and `requirements-tryon3d.txt`. |
| **Dev / QA** | `pytest==9.0.3`, `mypy==1.20.0`, `flake8==7.3.0`, `black==26.3.1`, `isort==8.0.1` | Check `pyproject.toml`/CI compatibility before major bumps |
| **Parked Eyes & Training** | `inference-server/eyes/requirements.txt` (`fastapi==0.115.6`, `huggingface_hub==0.27.0`), `inference-server/eyes/training/requirements-train.txt` (`bitsandbytes`, `trl`, `datasets`, `runpod`, `paramiko`) | Only active when `eyes` profile or LoRA training workflows run |

---

## 3. JavaScript / TypeScript Workspaces & Browser Extension

### Monorepo & Shared Packages
- **Root ([`package.json`](../package.json)):** `yarn@1.22.22`, Turborepo (`npx turbo`), `lightningcss@1.30.1`, and security `resolutions` (`cross-spawn`, `proxy-addr`, `shell-quote`, `websocket-driver`, `media-typer`, `reselect`).
- **Shared Packages:**
  - [`packages/api-client/package.json`](../packages/api-client/package.json): `axios@^1.8.4`
  - [`packages/i18n/package.json`](../packages/i18n/package.json): `i18next@^26.0.6`, `react-i18next@^17.0.4`
  - [`packages/types/package.json`](../packages/types/package.json): `zod@^3.24.4`

### Web App ([`apps/web/package.json`](../apps/web/package.json))
- **Core & State:** `react@^19.0.0`, `react-dom@^19.0.0`, `react-router-dom@^7.14.1`, `zustand@^5.0.15`, `axios@^1.8.4`, `zod@^3.24.4`
- **3D & Visualization:** `three@^0.184.0`, `@react-three/fiber@^9.6.1`, `@react-three/drei@^10.7.7`, `three-stdlib@^2.36.1`, `recharts@^3.10.1`, `framer-motion@^12.38.0`, `swiper@^14.2.0`, `html2canvas@^1.4.1`, `html5-qrcode@^2.3.8`
- **UI & Payments:** `tailwindcss@^3.4.17`, `@radix-ui/react-*` primitives, `lucide-react@^1.41.0`, `sonner@^2.0.3`, `bootstrap@^5.3.8`, `react-bootstrap@^2.10.10`, `vaul@^1.1.2`, `cmdk@^1.1.1`, `next-themes@^0.4.6`, `@paypal/react-paypal-js@^9.1.1`
- **Build / Test / Lint:** `@craco/craco@^7.1.0`, `react-scripts@5.0.1` *(legacy CRA — watch transitive CVEs)*, `eslint@9.23.0`, `@playwright/test@^1.62.0`, `puppeteer@^25.1.0`, `@testing-library/react@^16.3.2`
- **External CDN Assets ([`apps/web/public/index.html`](../apps/web/public/index.html), [`apps/web/src/index.css`](../apps/web/src/index.css)):**
  - Font Awesome `6.7.2` (`cdnjs.cloudflare.com`, SRI-pinned)
  - Bootstrap Icons `1.13.1` (`cdn.jsdelivr.net`, SRI-pinned)
  - Google Fonts (`Manrope`, `Playfair Display`, `Plus Jakarta Sans`, `Heebo`, `Assistant`, `Cairo`, `Rubik`)

### Mobile App ([`apps/mobile/package.json`](../apps/mobile/package.json), [`app.json`](../apps/mobile/app.json), [`eas.json`](../apps/mobile/eas.json))
- **Core SDK (Coupled):** `expo@~57.0.20`, `react-native@0.86.3`, `react@19.2.3`, `expo-*` suite (`expo-camera`, `expo-notifications`, `expo-secure-store`, `expo-updates`, etc.), `react-native-reanimated@4.5.1`, `react-native-worklets@0.10.1`, `react-native-screens@~4.26.0`, `react-native-safe-area-context@~5.7.0`, `react-native-svg@15.15.4`, `react-native-webview@13.16.1`, `@react-navigation/*@^7.x`, `@siteed/sherpa-onnx.rn`
- **Pre-release / Nightly Watch (High Drift Risk):** `nativewind@5.0.0-preview.2`, `react-native-css@0.0.0-nightly.5ce6396`, `tailwindcss@^4.0.0`
- **TypeScript & CLI:** `typescript@~5.8.3` *(keep aligned with Expo SDK; do **not** jump to TypeScript `7.0.x` until Expo SDK officially supports it)*, EAS CLI `>= 12.0.0`

### Android TWA ([`apps/android-twa/package.json`](../apps/android-twa/package.json), [`build.gradle`](../apps/android-twa/build.gradle))
- `@bubblewrap/cli@^1.28.1`, Android Gradle Plugin `8.9.1`, Gradle wrapper

### Chrome Extension ([`chrome-extension/package.json`](../chrome-extension/package.json), [`manifest.json`](../chrome-extension/manifest.json))
- `react@^18.3.1`, `react-dom@^18.3.1`, `vite@^6.0.7`, `@crxjs/vite-plugin@^2.0.0`, `tailwindcss@^3.4.17`, `lucide-react@^0.468.0`, Manifest V3 spec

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
  - `gemini-3.5-flash-lite` (Stylist Brain, Garment Vision, Crop, Detection across all tiers)
  - `gemini-3.1-flash-lite-image` (Nano Banana photo reconstruction & editing)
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
  - **Google Play Console:** Target Android API level / Android 15–16 edge-to-edge & R8 requirements (enforced in [`withGooglePlayRequirements.js`](../apps/mobile/plugins/withGooglePlayRequirements.js))
  - **Apple App Store Connect:** Minimum Xcode / iOS SDK submission deadlines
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
[`.github/workflows/weekly-dependency-audit.yml`](../.github/workflows/weekly-dependency-audit.yml) runs every Monday at `07:00 UTC` and:
1. Audits Python dependencies (`pip-audit` + PyPI latest version comparison & coupling flags).
2. Audits JS/TS workspaces (`yarn outdated` / `yarn audit --level high` across `apps/web`, `apps/mobile`, `chrome-extension`, `npm outdated` in `apps/android-twa`) and agent skills (`npx skills check`).
3. Scans the repository filesystem and production Docker base images (`mongo:7`, `python:3.11-slim`, `node:22-bookworm-slim`, `nginx:1.27-alpine`, `caddy:2-alpine`) with Trivy (`CRITICAL,HIGH`).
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
- **External Policies & Models:** Review Google Gemini model deprecation notices, PayPal/Atzmai webhook advisories, Expo SDK release notes, and Google Play / Apple App Store SDK deadline announcements.
