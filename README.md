# Andon

Where you go for anything your coding agents need from you.

The name comes from the andon cord on a factory line: a worker pulls it when they need help. In the first version, an agent adds a pull request it wants you to check. You check it and send it on. The PR comes back when a person reviews it, and it leaves when it merges or closes.

Andon is a SwiftUI app for one person, on macOS, iOS, and iPadOS, synced through your iCloud account. It's early: `docs/andon/plan.md` lays out the build, one PR at a time, and `docs/andon/design.md` holds the design.

## Build it

You need macOS 27, Xcode 27, and [XcodeGen](https://github.com/yonaskolb/XcodeGen).

```sh
scripts/check
open Andon.xcodeproj
```

To build under your own Apple account, set `BUNDLE_ID_PREFIX` and `DEVELOPMENT_TEAM` in `Config.xcconfig`.

The TypeScript team inbox this repo used to hold, prq, is at the `typescript` tag.

## License

MIT
