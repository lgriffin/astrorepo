# 049 Night report: requirements

Leigh asked (24 December 2026) what could be replicated from Ryan Clinton's
[telescopeyoke](https://github.com/Ryan-Clinton/telescopeyoke), then "let's integrate the 3 ideas
now". This is the first: its companion's report on where a night went. The other two are the measured
skyline (spec 050) and joining mosaic panels (spec 051).

## What this slice delivers

- **Data, Night report.** Pick a night and see its captured time split into usable, cloud or haze,
  bright sky, trailed, soft, left out by hand and not measured, each with what it rests on and what
  it likely means; then target by target; then the gaps with no frames.
- **On Home**, the latest night's split for three days after it.
- **Measure from the report**, for that night's lights only.
- **Grading against the best frames** (spec 019, GRD-004 and GRD-012). The report rests on the grades,
  and against the median a night that was mostly cloud passed its cloudy frames.

## What it reuses

The grades are spec 019's, with the user's limits and choices, so the report and a stack agree. The
rules are written anew in TypeScript; no telescopeyoke code is copied.

## Out of scope

- NINA and PHD2 logs, which telescopeyoke also reads: the Seestar and Vespera write neither.
- Scoring the weather forecast against what the frames saw.
- A night by local noon: nights are noon to noon UTC across the app (observingNightOf).

## Requirements

| ID | Pattern | Requirement |
|----|---------|-------------|
| NRP-001 | Ubiquitous | The system shall split the exposure of a night's lights into usable, cloud or haze, bright sky, trailed, soft, left out by hand and not measured, each light counted once by its grade, with cloud before bright sky, trailed and soft when several limits failed. |
| NRP-002 | Ubiquitous | The system shall list, for each target and filter of the night, its lights, the time captured and the time usable. |
| NRP-003 | Event | When a camera's lights leave a stretch at least five minutes longer than the usual time between its frames, the system shall list the gap with the time lost and its likely reason: a change of target, filter or exposure, cloud when a frame beside it was dimmed, or that the files do not say. |
| NRP-004 | Unwanted | If the same capture is indexed in two folders, then the system shall not count it twice; lights that match by time, camera and file name but measure differently are two captures. |
| NRP-005 | Unwanted | If a light has not been measured or could not be, then the system shall list it as not measured and shall not count it as usable. |
| NRP-006 | Event | When the user measures a night, the system shall measure that night's lights only, a batch at a time, and try unreadable ones again only when asked. |
| NRP-007 | State | While the latest night with lights is no more than three nights ago, Home shall show where its time went and link to its report. |
| NRP-008 | Unwanted | If a night has no lights, or lights with no exposure in their headers, then the system shall say so and not invent a time. |
