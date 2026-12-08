---
name: verify-cli
description: >
  Verify a change to the `andon` CLI: its commands, output, and exit codes. Use after changing `CLI/`.
---

# Verify the CLI

The CLI is proven when each command the change touches prints what you expect, on the stream you expect, with the exit code you expect.

## Files this skill covers

- `CLI/`

## 1. Run the checks

Run `scripts/check`. It also tests that the Mac app carries the CLI at `Andon.app/Contents/Helpers/andon`.

**Done when:** `scripts/check` passes on the commit you're verifying.

## 2. Run each command

Build the Mac app into `.scratch/build`:

```sh
xcodebuild -project Andon.xcodeproj -scheme Andon -destination 'platform=macOS' -derivedDataPath .scratch/build -quiet CODE_SIGNING_ALLOWED=NO build
```

Run each command the change touches with `.scratch/build/Build/Products/Debug/Andon.app/Contents/Helpers/andon`. Read the exit code with `echo $?`.

**Done when:** each command the change touches prints the output, on the stream, with the exit code you expected.

## 3. Write the evidence

For each command, record the command, its output, and its exit code.
