# Personal Training Tracker (mobile-first app)

## What this is
A personal app for one user (a 15-year-old athlete) to follow and track a 3-day gym plan, inspired by a young Jackie Chan's athletic build. The plan, weights, sets, reps and form cues are already defined in `data/plan.json`. Exercise pictures are in `assets/poses/` (`<image>_start.png` and `<image>_end.png`). **Do not change the sets, reps or weights in the plan data without the user asking.** The user will edit weights inside the app as they progress.

Read `data/plan.json` first. It is the source of truth.

## Goals
1. Show today's workout (Mon = A, Wed = B, Fri = C, other days = Recovery & mobility) with the start/end pictures and the form cue for each exercise.
2. Let the user log every set quickly on a phone (weight, reps, how hard it felt).
3. Show progress over time and suggest the next weight using the plan's progression rules.
4. Work offline and stay private.

## Recommended stack (change it if you have a better reason)
- Progressive Web App: React + TypeScript + Vite, installable on the phone's home screen.
- Local storage only: IndexedDB (e.g. Dexie). **No accounts, no backend, no analytics, no third-party trackers.** The user is a minor; their data stays on the device.
- Charts: a small library such as Recharts or uPlot.
- Mobile-first, big tap targets, dark and light mode, works in portrait on a phone.

## Screens
1. **Today**: date, which workout is scheduled, a "Start workout" button. On recovery days show the mobility list.
2. **Workout session**: one exercise at a time (or a scrollable list).
   - Start/end pictures, the form cue, the target ("3 × 8–12") and the suggested test weight.
   - One row per set with: weight (kg), reps, and a 3-button effort rating (see below). A "same as last set" quick-fill.
   - Rest timer that starts after a set is logged (120 s after big lifts, 60–120 s after smaller ones; user can change it).
   - A "pain / dizziness" flag per exercise that stores a note and shows a gentle "stop and don't train through it" message.
3. **History**: list of past sessions, tap to see the sets.
4. **Progress**: per-exercise chart of the top weight and total reps over time, plus a simple personal-bests list.
5. **Plan**: browse A / B / C / Recovery, edit the target weight of an exercise, edit the weekday schedule.
6. **Settings**: dumbbell increment (default 2 kg), per-machine stack increment (default 5 kg, unknown), body weight (optional), export / import JSON backup, delete all data.

## Effort rating (per set)
Three buttons instead of RPE numbers:
- "Easy" = 4+ reps left
- "Right" = 2–3 reps left (the target)
- "Very hard" = 0–1 reps left

## Progression logic (from the plan)
After each session, for each exercise compute a suggestion for next time:
- If any set did not reach the bottom of the rep range with clean form: suggest reducing the load by about 5–10% (round to the next practical increment).
- If all sets reached the top of the rep range and were rated "Easy" or "Right": suggest the smallest available increment (2 kg for dumbbells, the machine's stack increment otherwise).
- Otherwise: keep the weight.
- Show the reason in plain words (e.g. "All 3 sets hit 12 reps, so try 67 kg").
- Never suggest a one-rep max test. Never suggest training to failure.

## Special cases in the data
- Dumbbell exercises: `perHand: true` means the weight is per dumbbell. Romanian deadlift has `totalForBothDumbbells: true`, so show the total across both.
- Time-based exercises (`timeBased: true`, side plank): log seconds per side, not reps. Add a built-in hold timer.
- `perSide: true`: log left and right (or one value for both).
- Pull-up: log reps and an optional "assistance (kg)" value. Current max clean reps is about 6–7, so the target 3 × 6–10 may need light assistance on later sets.
- Recovery exercises: log as done / not done (checkboxes) and optional notes. Easy walk logs minutes.

## Extra features worth adding (after the basics work)
- Streak and weekly consistency view (3 workouts per week), without guilt messages on rest days.
- A simple sleep log (hours): the plan recommends 8–10 hours for teenagers, and flags prioritising sleep before adding volume if the user regularly sleeps only about 6 hours.
- Printable or exportable workout log (CSV).
- Notes per session ("felt tired", "new gym").

## Safety copy to keep in the app
- This is general fitness guidance, not medical advice. If the user has an injury or health concern, they should check with a qualified professional.
- Ask a qualified gym instructor to check unfamiliar lifts and machine setup.
- Stop if there is sharp pain, dizziness or unusual symptoms.
- Get a coach for martial arts, flips, aerial tricks and high-risk stunts; do not try movie stunts alone.
- Eat regular meals and avoid restrictive dieting while growing and training. Do not add calorie counting, weight-loss goals or body-image scoring to the app.

## Tone and design
- Friendly, direct and encouraging, never shaming. Short sentences, no jargon.
- Colours used in the PDF: Workout A red `#D7382D`, B blue `#2563C9`, C green `#1F9D6B`, Recovery teal `#0E8F9A`, navy `#12203A`, gold `#F2B134`.
- Pictures have rounded corners and a light grey-blue background; show start and end side by side with a small arrow between them.

## Suggested build order
1. Scaffold the PWA, load `data/plan.json`, show Plan and Today screens.
2. Workout session screen with set logging saved to IndexedDB.
3. Rest timer and effort buttons.
4. History and Progress charts.
5. Progression suggestions.
6. Settings, JSON export/import, offline caching, install prompt.
7. Extras (sleep log, streaks, CSV export).

## Definition of done for each step
Runs locally, works in a phone-sized viewport, no data leaves the device, and the plan numbers match `data/plan.json` exactly.
