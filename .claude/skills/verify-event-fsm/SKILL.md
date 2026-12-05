---
name: verify-event-fsm
description: Model-check the Surf Replay event detector state machine (src/core/fsm.js). Use whenever a change touches src/core/fsm.js, the segment driver segmentWindows(), the observation alphabet, or the P thresholds in counts of windows.
---

# Verify the event detector state machine

## What is promised

The detector turns per-window observations (CALM, STILL, PERIODIC, SPIKE, SMOOTH, CHAOS) into paddle / takeoff / ride / wipeout segments. A bug here shows the surfer rides that never happened, or merges a wipeout into a ride.

| Invariant | Plain rule | Harm if broken |
|---|---|---|
| RideOnlyAfterTakeoff | A ride starts only right after a takeoff | Rides counted from paddling or wobble |
| TakeoffNeedsPaddleOrQuietIdle | A takeoff starts from paddling, or from IDLE only after P.STILL_QUIET windows of STILL (a pop-up from a floating board) | Takeoffs counted on a stray spike over moving water |
| WipeoutEndsInIdle | After a wipeout the detector rests before anything else | Wipeout tails counted as paddling or riding |
| EntryMatchesEvidence | Each segment starts only on its own evidence: paddle on PERIODIC, takeoff on SPIKE, ride on SMOOTH, wipeout on CHAOS. One exception: an abandoned takeoff may fall back to paddle | A wipeout or a bump counted as a ride |
| SegmentsOrdered | The backdated start of a new segment never reaches into the start of the previous one | Overlapping or empty segments in the list and charts |
| TakeoffBounded | A takeoff lasts at most P.TAKEOFF_MAX windows | A takeoff that never ends |
| CountersBounded, ChangeReported, ChangeIsChange | State stays finite and every mode change is reported | The model check would be unsound |
| NoTrap | From every reachable state the detector can get back to IDLE | Detector stuck in one mode for the rest of the session |
| DriverSegments | segmentWindows() emits non-empty, non-overlapping segments, each ride glued to its takeoff | Same as above, at the driver level |

## Run

```sh
cd ~/SurfIMU/viewer
node scripts/verify-fsm.mjs        # the model check on the real code
node scripts/fsm-mutants.mjs       # proves the check fails on 8 one-line breaks
```

Both take a few seconds (Node 24). `npm run verify:fsm` runs both.

## Tool and scope

The check imports the real `step()` and `segmentWindows()` and explores them. There is no hand-written model to drift. TLA+ was not used because the code is a pure function over a finite state, so exhaustive exploration of the code itself answers the same question with no translation step.

- `step()`: breadth-first search over every reachable state. Counters saturate at P.DWELL_CAP and P.STILL_CAP, so the 3,221 states cover every input sequence of any length.
- `segmentWindows()`: every observation sequence up to length 8 (2,015,538 sequences over 6 observations), plus 20,000 random runs of length 240 built from repeated observations. This part is bounded and is not a proof for longer sequences.
- Not covered: the classifier thresholds in src/core/features.js, turn counting in src/core/events.js, and whether the observations are right for real surf data. Those are scored against synthetic ground truth by `node scripts/score-detector.mjs` and test/events.test.mjs.

## Reading a result

`OK: all invariants hold` is a pass. A `VIOLATION <name>` line gives the rule and the shortest observation path to it. In that path, `PERIODIC→IDLE` means the detector saw PERIODIC and is now in IDLE. Replay the path by hand against the TABLE in src/core/fsm.js.

- **The path shows a real wrong order** (for example a ride straight from paddle): fix fsm.js, not the check.
- **The rule itself changed on purpose** (for example the owner wants rides allowed without a takeoff): update the invariant in scripts/verify-fsm.mjs and the table above, then update the mutant that guards it in scripts/fsm-mutants.mjs.
- **A mutant says STALE**: its anchor text no longer exists in fsm.js. Re-anchor it on the new code, keeping it the same kind of break.

History: the first version of this check missed a scratch break where CHAOS during a takeoff opened a ride, because a ride after a takeoff is allowed. EntryMatchesEvidence and its mutant were added for that gap.

## Coverage record

- Files: src/core/fsm.js (step, initialState, TABLE, P, segmentWindows)
- Last confirmed: 2026-12-05, sha256 of src/core/fsm.js starts with `195833525625a8b5`.
- Check: `shasum -a 256 src/core/fsm.js`. If it differs from the recorded hash, rerun both commands above. Update the hash here only after both pass and the table above still describes the code.
