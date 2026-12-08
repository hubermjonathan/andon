---
name: verify-notifications
description: >
  Verify a change to who prq notifies and when: reviewers, quiet hours, the priorities that notify,
  the jobs that hold a notification, and the event cursor the notifier reads from. Use after changing
  `notify.ts` or `scheduler.ts`.
---

# Verify notifications

Notifications are proven when, on a live server, each person who should hear about a PR gets a `notify` event on their stream at the right time, and no one else does.

## Files this skill covers

- `packages/server/src/notify.ts`
- `packages/server/src/scheduler.ts`

## 1. Run the checks

Run `pnpm check`. The `notifications` tests in `packages/server/src/app.test.ts` pass a clock to `run(db, [notifier(db)], now)`, so they cover quiet hours without waiting. Add a test there for each rule the change adds or changes.

**Done when:** `pnpm check` passes on the commit you're verifying.

## 2. Watch a stream on the dev server

1. Start `pnpm dev` as a background process.
2. As ana, create a team and add bo and cy. A team's times are in its time zone, UTC unless you set one, so set quiet hours that don't include now with `bin/prq update-team --team web --quiet-start <time> --quiet-end <time>`.
3. Follow bo's stream as a background process, writing to a file. curl needs `-N`, or it holds the events in its buffer:

   ```sh
   curl -sN -H "authorization: Bearer $(cat .scratch/dev/bo/token)" "$(cat .scratch/dev/url)/api/events" > .scratch/dev/bo.events
   ```

4. Cause each case the change touches, and read bo's file after each:
   - A team deposit at a priority that notifies: bo gets `event: notify` within a second, unless bo deposited it, wrote it, or isn't one of its reviewers.
   - A priority that doesn't notify, or no priority: nothing.
   - Quiet hours: set them to end two minutes from now, then deposit at P1. Nothing comes until they end, then it comes within a minute.
   - A priority that skips quiet hours: it comes right away, even in quiet hours.
   - A raise to a priority that notifies: it comes with `"reason":"raised"`, and not to whoever raised it.
   - A deposit into bo's own inbox, made as bo: bo gets it right away, even in quiet hours.
5. Hold a notification in quiet hours, then stop the server. Start it again with the same folder after quiet hours end, and check that the notification comes then.

**Done when:** each case shows on bo's stream when you expected it, and ana's stream has no `notify` event for bo.

## 3. Write the evidence

Record each command and the stream lines it caused, trimmed to the `event: notify` lines with their person, PR number, and `reason`.

## Where notifications go wrong

- The notifier reads events from its own position in the `cursors` table. A new database starts it at 0. The migration that added it started an existing database at its latest event, so deposits from before it don't notify. A new consumer of the events needs the same choice.
- A notification waits as a job keyed `notify:<deposit>:<person>`. A newer job with the same key replaces a held one, so a raise during quiet hours sends one notification, not two.
- A held notification checks its PR again when it's due. It drops when the PR has left the inbox, or has fallen to a priority that doesn't notify.
- The server runs the notifier after each recorded event and once a minute. A notification held for quiet hours comes up to a minute after they end.
- `quietUntil` works in the team's time zone. Test a change to it across midnight and across a daylight saving change.
