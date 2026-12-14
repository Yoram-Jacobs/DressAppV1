---
name: deploy
description: Commits local changes, pushes to origin main, and accesses the production server via WSL SSH to pull the latest AI-Stylist changes, rebuild the Docker Compose stack, and verify container health.
---

# Deploy — Commit, Push & Remote Deploy

## 1. Inspect, Stage & Commit Local Changes
Run `git status --short`. If there are modified or new project files to release:
- Stage **only the explicit intended files** (`git add -- <files...>`) — never run `git add -A` or `git add .` so untracked scratch files are not swept in.
- Verify `git diff --cached --name-only` contains only the intended files.
- Commit with a concise conventional commit message (`git commit -m "<type>(<scope>): <summary>"`).

If nothing needs committing, proceed straight to Step 2.

## 2. Push to `origin main`
Push non-interactively using Git for Windows' OpenSSL backend (avoids Windows Schannel `SEC_E_UNTRUSTED_ROOT` and WSL credential hangs):

```powershell
$env:GIT_TERMINAL_PROMPT = "0"; git -c http.sslBackend=openssl push origin main; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; Write-Output "PUSHED_SHA=$(git rev-parse --short HEAD)"
```

Never force-push; stop and report if non-fast-forward.

## 3. Pull & Rebuild on Production VPS (WSL SSH)
Because the SSH keys for `178.105.144.142` are configured inside WSL, run:

```powershell
wsl ssh root@178.105.144.142 "cd /srv/AI-Stylist && git pull origin main && cd deploy && docker compose up -d --build"
```

## 4. Verify Production Health
Confirm the VPS `HEAD` matches `PUSHED_SHA` and containers (`dressapp-backend`, `dressapp-frontend`, `dressapp-mongo`, `dressapp-caddy`) are healthy:

```powershell
wsl ssh root@178.105.144.142 "cd /srv/AI-Stylist && git rev-parse --short HEAD && cd deploy && docker compose ps"
```
