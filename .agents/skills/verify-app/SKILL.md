---
name: verify-app
description: >
  Verify a change to the Andon app or its build: the views, the tests, `project.yml`, `Config.xcconfig`,
  `scripts/check`, and the CI workflow. Use after changing any of them.
---

# Verify the app

The app is proven when `scripts/check` passes, and each screen the change touches looks right on the Mac and in the iPhone, iPad, and iPhone Duo simulators.

## Files this skill covers

- `.github/workflows/check.yml`
- `Andon/`
- `AndonTests/`
- `Config.xcconfig`
- `project.yml`
- `scripts/check`

## 1. Run the checks

Run `scripts/check`. For a change to `.github/workflows/check.yml`, also read the check's result on the PR.

**Done when:** `scripts/check` passes on the commit you're verifying.

## 2. Run it on each device

Build both platforms into `.scratch/build`:

```sh
for d in 'platform=macOS' 'generic/platform=iOS Simulator'; do
  xcodebuild -project Andon.xcodeproj -scheme Andon -destination "$d" -derivedDataPath .scratch/build -quiet CODE_SIGNING_ALLOWED=NO build
done
```

On each simulator the change touches, run the app and take a screenshot. The bundle ID is `BUNDLE_ID_PREFIX` from `Config.xcconfig`, plus `.andon`.

```sh
d="iPhone 18 Pro"   # also "iPad Pro 13-inch (M5)" and "iPhone Duo"
xcrun simctl boot "$d"; xcrun simctl bootstatus "$d" -b
xcrun simctl install "$d" .scratch/build/Build/Products/Debug-iphonesimulator/Andon.app
xcrun simctl launch "$d" io.github.hubermjonathan.andon
xcrun simctl io "$d" screenshot .scratch/shots/iphone.png
xcrun simctl shutdown "$d"
```

iPhone Duo has two screens. Folded, the app is on the outer one, so pass `--display=primary` to `screenshot`. `simctl` has no way to unfold it, so ask Jon to check the unfolded screen when the change needs it.

On the Mac, run `open .scratch/build/Build/Products/Debug/Andon.app`. The app has a tray icon in the menu bar and no Dock icon. Click the icon to see the inbox, and click **Open Window** for the full window. Taking a screenshot or clicking from the shell needs Screen Recording and Accessibility access, so without them, ask Jon to look.

**Done when:** each screen the change touches shows what you expect on each device.

## 3. Write the evidence

Record the output of `scripts/check`, trimmed to the lines that show the result, and attach the screenshots.
