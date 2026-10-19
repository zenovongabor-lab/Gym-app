# Gym-app: Personal Training Tracker

A mobile-first, offline PWA for following and logging a 3-day gym plan.
The brief is in [`CLAUDE.md`](CLAUDE.md). The plan in [`data/plan.json`](data/plan.json) is the source of truth.

**Privacy:** there are no accounts, no backend and no analytics. All logs stay in IndexedDB on the device.

## Run it

```sh
npm install
npm run dev        # http://localhost:5173 (use a phone-sized viewport)
npm run build      # typecheck + production build with service worker
npm run preview    # serve the build, installable and offline-capable
npm run build:artifact  # one self-contained HTML file: dist-artifact/training-app.html
```

The `build:artifact` file has every picture inlined and makes no network requests. It has no
service worker, so it does not work offline; use the normal build for that.

## Built so far (build order steps 1–4)

- **Today**: works out the scheduled session from the weekday (Mon A, Wed B, Fri C, otherwise Recovery), lets you pick a different one, and has Start / Resume.
- **Plan**: shows the schedule and workouts A / B / C / Recovery with start→end pictures, cues, targets and test weights.
- **Workout session**: one card per exercise with a row for each set: weight (pre-filled from the last set, the last session or the plan's lower test weight), reps, Easy / Right / Very hard effort, and "Same as last set". It handles per-hand and total dumbbell weights, per-side values (one value or left/right), seconds for the side plank and pull-up assistance kg. Each exercise has a pain/dizziness flag with a stop message. There are also session notes and a Finish button.
- **Recovery session**: done checkboxes, minutes for the walk and optional notes.
- **Rest timer**: starts when a new set is logged. It runs 120 s after the big compound lifts, 90 s after smaller ones and 60 s after the side plank. Use −15 / +15 to change it, and the app remembers the new length for that exercise. It beeps and vibrates when rest is over.
- **Hold timer** (side plank): counts up and beeps at the bottom and top of the 20–40 s range. Stop fills in the seconds, for one side or for left and right.
- **History**: lists past sessions, newest first, with the workout, date, sets logged, note and whether the session was finished. Tap one to see every set (weight × reps · effort), recovery check-offs and any pain flags. From there you can edit the sets or delete the session after a confirmation.
- **Progress**: pick a logged exercise to see two charts, top weight per session and total reps (or seconds) per session. Tap a chart to see the exact value and date, or switch to a table view. Below the charts is a personal-bests list: heaviest set for weighted lifts, most reps in a set, longest side-plank hold. Charts are plain SVG, so there is no chart library and nothing to load online.
- **PWA**: manifest, icons, and a service worker that caches the app and all pose pictures for offline use.

## Next (from CLAUDE.md)

5. Progression suggestions and editing plan weights and schedule · 6. Settings, JSON export/import, install prompt · 7. Extras (sleep log, streaks, CSV)

## Layout

```
data/plan.json        plan data (do not change numbers without asking)
assets/poses/         <image>_start.png / <image>_end.png
src/plan.ts           plan types and display helpers
src/db.ts             Dexie (IndexedDB) schema
src/screens/          Today, Plan, Session, History, HistoryDetail, Progress
src/stats.ts          per-session totals, set descriptions, personal bests
src/rest.ts           default rest lengths per exercise
src/alert.ts          beep + vibration (generated locally)
src/components/       SetRow, ExerciseCard, RecoveryItem, PainFlagBox, PosePair, RestTimer, HoldTimer, LineChart
```
