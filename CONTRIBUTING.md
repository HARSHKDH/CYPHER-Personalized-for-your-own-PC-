# Contributing to C.Y.P.H.E.R.

Thank you for helping improve C.Y.P.H.E.R. — Your Personal AI Assistant. This
guide explains how to set up the project, run each part of it, and submit a
change. Every command below comes from the scripts that already exist in this
repository.

## Prerequisites

- **Node.js >= 18 with npm** — the server pins `node >= 18.0.0` in its
  `engines` field.
- **Python 3 with pip** — used by the OS-automation layer in `python/`.
- **Windows** for the desktop-control features — the Python layer depends on
  Windows-specific packages (`pycaw`, `comtypes`, `screen-brightness-control`)
  and `python/apps.json` registers applications with Windows paths such as
  `C:/Program Files/...`.

## Repository layout

| Path | Contents |
| --- | --- |
| `client/` | React 18 + Vite frontend: the HUD, voice and face authentication, and theming. Face recognition uses `face-api.js`. |
| `server/` | Node.js backend: Express, Socket.IO, Mongoose, Multer, Helmet, plus the Anthropic and Google Gemini SDKs. |
| `electron/` | Electron desktop shell (`main.js`) for the always-on background assistant. |
| `python/` | OS-automation layer (pyautogui, selenium, mss, psutil and friends) plus `apps.json`, the registry of launchable applications. |
| `test/` | Repository tests — currently the cross-package version consistency check. |

## Setup

Install the JavaScript dependencies for the root, server, and client packages
in one step:

```bash
npm run install:all
```

Install the Python dependencies:

```bash
npm run install:python
```

The Electron shell is a separate package with its own dependencies:

```bash
cd electron && npm install
```

The server loads configuration from environment variables via `dotenv` and
calls the Anthropic and Google Gemini APIs through the SDKs declared in
`server/package.json`, so those API keys must be available in the server's
environment. The variable names are read in `server/index.js`.

## Running locally

Start the backend and the Vite dev server together (output is labelled
`SERVER` and `CLIENT`):

```bash
npm run dev
```

Or run each piece individually:

```bash
npm run server    # node server/index.js
npm run client    # Vite dev server for the React frontend
```

Run the Electron desktop shell:

```bash
cd electron
npm start         # electron . --no-sandbox
npm run dev       # same, with --inspect=9229 for debugging
```

There is no npm script that launches the Python layer; work with the scripts
in `python/` directly when changing OS-automation behaviour.

## Tests and verification

Run the test suite from the repository root:

```bash
npm test
```

This executes `test/version.test.js`, which asserts that the `version` field
is identical across `package.json`, `client/package.json`, and
`server/package.json`. If you bump the version, bump all three together or
the test fails. `electron/package.json` carries its own version and is not
covered by this check.

For frontend changes, confirm the client still bundles:

```bash
cd client && npm run build
```

The repository's CI verifies builds and tests, so run `npm test` locally
before opening a pull request to keep CI green.

## Code style

No linter is configured; please match the style of the code around you:

- Two-space indentation, as used in the `package.json` files and `client/src`.
- Single quotes in JavaScript and JSX.
- Keep the existing comment voice, including the `// ── Section ──` banner
  comments used to divide files.

## Submitting a change

1. Create a branch for your change.
2. Keep each pull request to one coherent change.
3. Verify locally: `npm test`, plus `npm run dev` and
   `cd client && npm run build` for anything touching the UI.
4. Write a Conventional Commit message — the history uses `feat:`, `fix:`,
   `docs:`, `test:` and `ci:`, often with a scope, for example
   `fix(hud): adaptive voice detection and wake-word mishearings`.
5. Open a pull request stating what changed, why, and how you verified it.

## Common contribution recipes

- **Add a launchable application:** add an entry to `python/apps.json` with a
  `path`, a `process` name, and the spoken `aliases` it should answer to.
  Per-user install paths use the `{username}` placeholder, as in the existing
  entries.
- **Bump the assistant version:** update `package.json`,
  `client/package.json`, and `server/package.json` together so `npm test`
  stays green.
- **Frontend work:** UI lives in `client/src/components`, shared state in
  `client/src/context`, reusable logic in `client/src/hooks`, and small
  helpers in `client/src/utils`.

The project is MIT-licensed; contributions are accepted under the same terms.
