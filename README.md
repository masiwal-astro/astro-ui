# Dasha Astro

A cinematic interface for [Dasha Astro](https://www.dashaastro.com) integrated end-to-end with the `astro-main` backend (`https://api-rkgz2ttojq-uc.a.run.app` + Firebase Auth `dasha-astro-5e819`).

One particle field behind the landing page morphs with the scroll: a crisp sun, nine Navagrahas, an open palm, a north-Indian chart, a quiet starfield, then a sun-wheel. The sanctuary covers live 3-tradition consultation streaming, birth details with place autocomplete, live Swiss Ephemeris D1/D9/D10 charts, Vimshottari Mahadasha/Antardasha/Pratyantar timing, Family Vault synced to Firestore, Birth Time Rectification (BTR), credit ledger & daily check-in, and Firebase Phone OTP authentication.

## Run locally

```bash
npm install
npm run dev
```

The dev server binds to [http://127.0.0.1:4327](http://127.0.0.1:4327) and proxies `/api/*` to `https://api-rkgz2ttojq-uc.a.run.app` (configurable via `VITE_API_PROXY_TARGET`). `npm run build` typechecks and writes `dist/`.

## Environment variables (optional overrides)

| Variable | Purpose | Default |
| --- | --- | --- |
| `VITE_API_BASE_URL` | Override backend API origin | `''` on localhost (uses Vite `/api` proxy); `https://api-rkgz2ttojq-uc.a.run.app` in production |
| `VITE_API_PROXY_TARGET` | Dev/preview Vite proxy target for `/api` | `https://api-rkgz2ttojq-uc.a.run.app` |
| `VITE_FIREBASE_*` | Override Firebase Web SDK config keys | `dasha-astro-5e819` production config |
| `VITE_FIREBASE_DISABLE_APP_VERIFICATION` | Set `true` locally when testing with Firebase Console whitelisted test phone numbers | `false` |

## Deployment notes

- `astro-main` already allows `https://dashaastro.com` and `https://www.dashaastro.com` in `_DEFAULT_CORS_ORIGINS`.
- In Firebase Console for project `dasha-astro-5e819` → **Authentication → Settings → Authorized domains**, ensure `dashaastro.com` and `www.dashaastro.com` are listed so Firebase Phone Auth OTP works on the custom domain.
- Deploy hosting from `astro-ui/`:
  ```bash
  npm run build
  firebase deploy --only hosting
  ```

## Routes

| Path | Screen |
| --- | --- |
| `/` | Landing: 3D particle morph, live place lookup search, sample reading, tools, pricing, FAQ |
| `/login` | Firebase Phone OTP sign-in (`/api/auth/verify-otp`) |
| `/signup` | Firebase Phone OTP + birth profile onboarding (`/api/auth/signup`, 10 complimentary credits) |
| `/app` | Sanctuary (`?panel=` `consult`, `chart`, `dasha`, `vault`, `rectify`, `credits`, or `traditions`) |

Opening `/app` while signed out displays the published fictional Aarav Verma sample chart as a guest preview.

## Service Architecture

Screens communicate through `src/services/index.ts`:

- `src/services/firebase.ts` & `src/services/apiClient.ts` — Firebase Auth session, Phone OTP, and Bearer ID token injection
- `src/services/apiAuth.ts` — `/api/auth/*`, `/api/profiles*`, `/api/sessions*`, `/api/user/credits`, `/api/home/streak`
- `src/services/apiAstrology.ts` — `/api/search_place`, `/api/chart/planets` (+ exact Parashari D9/D10), `/api/dasha` (+ Pratyantar subdivision), `/api/analyze` (NDJSON streaming + cancel), `/api/rectify/*`
- `src/services/apiLedger.ts` — `/api/home/checkin`, `/api/user/credits/recharge`, `/api/feedback`
