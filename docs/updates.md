# Updates

Installed copies of Flagship update themselves. The source repo `ArtemKudriaC/flagship` stays private; releases go to the
public repo `ArtemKudriaC/flagship-releases`, which installed copies read. Same scheme as Agent Cockpit, with Electron's
built-in `autoUpdater` (Squirrel.Mac) instead of Sparkle.

## How a copy checks

`src/main/updates.ts` (main process only). 10 seconds after start, then every 24 hours, and when the owner presses
`Check for updates` in Settings (row `Updates` at the end of the "This Mac" card), it reads
`https://github.com/ArtemKudriaC/flagship-releases/releases/latest/download/releases.json`. `FLAGSHIP_UPDATE_FEED`
overrides that URL only in a dev run (not packaged), or in a packaged app when `FLAGSHIP_UPDATE_TEST=1` is set and the
URL starts with `http://127.0.0.1`; otherwise it is ignored. The app reads the feed itself first and compares
`currentRelease` with its own version by number (`src/main/feed.ts`); only a strictly greater version is handed to
Squirrel, anything else ends in `none` (so a feed cannot downgrade a copy). If the feed cannot be read the state is
`error`. If the feed names a newer version, Squirrel downloads the zip, checks that its code signature
satisfies the running app's, and the state becomes `ready`. The app never restarts on its own: the owner presses
`Restart to update`.

States: `idle`, `checking`, `available`, `downloading`, `ready`, `none`, `error`. In a dev run or a build without a valid
signature, a check ends in `error`: `Updates need a signed build` (dev) or `The update failed its signature check`
(ad hoc build). With `FLAGSHIP_E2E=1` a check goes to `none` with no network.

The feed is Squirrel.Mac's `json` server type:
`{ currentRelease, releases: [{ version, updateTo: { version, pub_date, notes, name, url } }] }`; `url` is the zip of the
release. The app hands the feed to Squirrel only when `currentRelease` is greater than the running version.

## The two repos and a release

A release `v<version>` of `flagship-releases` holds three files: `Flagship-<version>-arm64-mac.zip` (signed, notarized,
stapled app), `releases.json` (the feed) and `Flagship-<version>-arm64-mac.zip.sha256`. `releases/latest/download/`
always points at the newest one.

Signing uses `Developer ID Application: Artem Kudria (NTD4L9VHS7)` with the hardened runtime and
`build/entitlements.mac.plist` (JIT, unsigned executable memory, microphone). The voice helper
`Resources/voice/flagship-asr` is signed too. Notarization uses the keychain profile `cue-notary`
(`NOTARY_PROFILE` overrides).

```
npm run release -- 0.1.0            # sign, notarize, verify, zip, write the feed; publishes nothing
PUBLISH=1 npm run release -- 0.1.0  # same, then gh release create on ArtemKudriaC/flagship-releases
```

`scripts/release.mjs <version>` refuses a dirty git tree, a version below `package.json`'s and (with `PUBLISH=1`) a version already published; the same version is allowed, so 0.1.0 can be the first release. It bumps
`package.json` (and the lock file), builds, packages with `SIGN=1 NOTARIZE=1`, runs `codesign --verify --deep --strict`,
`spctl -a -vv` and `stapler validate`, then writes `out/release/`. It prints what to commit: the version bump, which goes
in with the release. `PUBLISH=1` is the only thing that runs `gh release create`; it refuses if the public repo does not
exist. Without it, nothing leaves this Mac.

`npm run package` still builds an unsigned app. `SIGN=1` signs, `NOTARIZE=1` (only with `SIGN=1`) notarizes and staples.
`APP_VERSION` and `OUT_DIR` override the version and the output folder. The packaged app holds only `out/main`,
`out/preload`, `out/renderer` and `package.json`: no fixtures, tests, docs or scripts. A packaged app reads the real squad
(`FLAGSHIP_SOURCE` unset means `squad`); dev and the end-to-end tests stay on `fake`.

## Test locally

`npm run test:update` builds and signs version A (the current one) and B (patch + 1) under `out/update-test/`, serves B and
a feed from `127.0.0.1`, launches A with `FLAGSHIP_UPDATE_FEED` and `FLAGSHIP_UPDATE_TEST=1`, checks until `ready`, installs, and asserts the bundle
and the relaunched app are B. Negative case: an ad hoc signed B must end in `error` and leave A untouched. Nothing is
installed in `/Applications`; the copy that updates lives in `out/update-test/`.

## What needs the owner

1. Create the public repo once: `gh repo create ArtemKudriaC/flagship-releases --public`.
2. Run the first publish: `PUBLISH=1 npm run release -- 0.1.0` from a clean tree, then commit the version bump.
3. Copies installed before the first release have nothing to update from; the first install is a manual unzip into
   Applications.
