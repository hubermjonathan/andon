# Andon

Andon is where you go for anything your coding agents need from you. In v1, an agent adds a pull request it wants you to check, and Andon follows it until it merges. It's a SwiftUI app for one person, on macOS, iOS, and iPadOS. `docs/andon/design.md` is the design, and `docs/andon/plan.md` is the build plan, one PR at a time.

## Layout

- `project.yml`: the XcodeGen spec for the three targets. The generated `Andon.xcodeproj` isn't in git, so run `xcodegen generate` after you pull or change `project.yml`.
- `Config.xcconfig`: the bundle ID prefix and the Apple team ID. A fork sets its own.
- `Andon/`: the app, for every device. The Mac version lives in the menu bar and has no Dock icon.
- `CLI/`: the `andon` CLI. The Mac app carries it at `Andon.app/Contents/Helpers/andon`.
- `AndonTests/`: the tests, which run on the Mac, hosted in the app.

## Work here

- Every target requires OS version 27. Build with Xcode 27.
- `scripts/check` checks the verify skills' coverage, generates the project, runs the tests on the Mac, and builds for the iOS simulator. Run it before every commit. CI runs it on each PR.
- Keep this repo free of any one company's names, hosts, and config.
- Commit subjects are `<scope>: <description>`, 50 characters at most. Changes land through PRs, squash-merged.

## Verify your work

Each area has a verify skill beside its code, at `<folder>/.agents/skills/verify-<area>/SKILL.md`, and each skill lists the files it covers. A `.claude/skills` beside each `.agents/skills` links to it, for Claude Code.

- Before you call a change done, follow each verify skill that lists a file you changed.
- In the same change, update each of those skills wherever your change makes it wrong or incomplete. When your change starts a new area, write its verify skill.
- `scripts/check` fails when a file has no verify skill, or when a skill lists a file that's gone. Docs and the agent instructions need no skill.
