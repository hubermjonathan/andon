# Build Andon

This plan builds Andon on Jon's personal Mac, one PR at a time. Read [`design.md`](design.md) first: it holds every decision, and Jon settled each one in a design session. Bring any change to the design to Jon before you build it.

Steps marked **Jon** need him: a sign-in, a purchase, or a click in a web console. When you reach one, name the exact step and wait until he says it's done.

## 1. Set up the Mac

1. Check the machine: `sw_vers` shows macOS 27, `gh auth status` shows `hubermjonathan`, and an iCloud account is signed in. **Jon:** update to macOS 27, or sign in, where a check fails.
2. **Jon:** join the Apple Developer Program with his personal Apple ID. Enrollment can take up to 48 hours.
3. Install Xcode 27 and XcodeGen through dot, which declares every app and CLI tool in a module. Add the `xcodes` and `xcodegen` formulas to `modules/apps/module.sh` in a PR to `hubermjonathan/dot`. **Jon:** sign in to `xcodes` with his Apple ID when it asks.
4. **Jon:** add his Apple ID to Xcode's Accounts settings, so automatic signing can create certificates and profiles.

**Done when:** `xcodebuild -version` prints Xcode 27, and `xcodegen --version` runs.

## 2. Put the TypeScript version away

Jon approved each of these GitHub changes in the design session:

1. Tag the last TypeScript commit on `main` as `typescript`, and push the tag.
2. Close PR #13 unmerged, with a comment that the team product carries on its Slack decisions.
3. Rename the repo from `hubermjonathan/prq` to `hubermjonathan/andon`. Clone it to `~/Code/andon`.

**Done when:** `git ls-remote --tags origin typescript` prints the tag, #13 is closed, and `gh repo view hubermjonathan/andon` answers.

## 3. PR: a Swift skeleton

Replace the TypeScript code with:

- `project.yml`, for the multiplatform app, the CLI, and the tests.
- An app that shows an empty list on every device.
- `scripts/check`.
- `AGENTS.md`, with `CLAUDE.md` as a symlink to it.
- The first verify skills, and a GitHub Actions workflow that runs `scripts/check` on each PR.

GitHub's macOS runner images may not carry Xcode 27 yet. Check the image's Xcode list before you pin one.

**Done when:** `scripts/check` passes locally and on the PR.

## 4. PR: items in iCloud

Add the `Item` record type, the store, the list, **Add**, and the swipes, on every device.

- Xcode's automatic signing creates the iCloud container `iCloud.<bundle ID prefix>.andon`. **Jon:** approve anything Xcode or the developer site asks for.
- Verify in simulators: the Mac, iPad, iPhone, and iPhone Duo, both folded and unfolded.

**Done when:** an item added on one simulator shows up on another, through the same iCloud account.

## 5. PR: the GitHub watcher

Add the Mac's token from `gh auth token`, the GraphQL query each minute, returns, CI status, and deleting items on merge or close.

- Test against a fake GitHub.
- Check each fake reply's shape against a real reply from the API before you rely on it.

**Done when:** the tests cover each change in `design.md`'s "How an item moves" section, and a real PR's review returns its item.

## 6. PR: the CLI

Add `andon add`, `andon list`, and `andon remove`, over the socket.

**Done when:** each command works against the running app, and fails with a clear error when its URL is bad.

## 7. PR: notifications

Add `Notice` records, the `CKQuerySubscription` on iPhone and iPad, the Mac's local notifications, and the cleanup of notices older than a day.

- Create the subscription in the development environment first. Creating one directly in production fails with CKError 12.
- **Jon:** deploy the schema to production in CloudKit Console (**Deploy Schema Changes**). TestFlight builds see only production.

**Done when:** an add through the CLI on the Mac puts a notification on a real iPhone within a minute.

## 8. PR: releases

**Jon:**
1. Create the app's record in App Store Connect. The API can't create apps.
2. Create an App Store Connect API key with the Admin role.
3. Accept the TestFlight invite on his iPhone and iPad.

Agent, after Jon's OK for each:
1. Create `hubermjonathan/homebrew-tap`, with a deploy key.
2. Set the Actions secrets with `gh secret set`.
3. Write the release workflow. It sends iPhone and iPad builds to TestFlight. It also exports a Developer ID Mac build, notarizes it, attaches its zip to a GitHub Release, and writes the cask's new version and checksum to the tap.
4. Add the tap and the `andon` cask to dot.

`xcodebuild -allowProvisioningUpdates` with the API key may sign in CI without exported certificates. Check that it covers Developer ID before you add certificates as secrets.

**Done when:** a merge to `main` puts a build in TestFlight that Jon installs, and `brew install --cask hubermjonathan/tap/andon` installs the Mac app with `andon` on the `PATH`.

## 9. Run it for real

**Done when:** Jon has run the whole flow on his own devices:

1. An agent on the Mac adds a PR, and the iPhone shows a notification.
2. Jon sends it on.
3. A person reviews it, and it comes back with a notification.
4. It merges, and it leaves.
