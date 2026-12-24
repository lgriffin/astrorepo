# 050 Measured skyline: requirements

The second of the three ideas from [telescopeyoke](https://github.com/Ryan-Clinton/telescopeyoke)
that Leigh asked for (24 December 2026). The same day Leigh asked for times: "can you give me times,
for example M42 is only above my horizon about 21:00".

Plans used one flat 30° limit all round. A roof to the south or an open east makes that wrong in both
directions.

## What this slice delivers

- **Settings, Your site, Your horizon.** A lowest altitude, and a skyline drawn on a chart, typed
  point by point, or read from a horizon file. It can be saved as one for N.I.N.A., KStars and Cartes
  du Ciel.
- **Every plan keeps to it**: Home, Shoot tonight, the seasons, the Messier mosaic and mosaic nights.
- **Times.** Each target suggested for tonight says when it is up and when it stands highest, in the
  time of the screen.
- **Sky planner, Up tonight.** Every catalogue target that clears the horizon on the night picked,
  with its times, Messier objects first, found by any of its names.

## Decisions

- Until a horizon is saved the limit stays 30° all round, so nothing changes for a site without one.
- The lowest altitude still applies over an open skyline, and the user can lower it: from 51.5°N M42
  never stands higher than 33°.
- Between two points the skyline is a straight line. Of two heights at one bearing the higher counts,
  and an exported file is never lower than what was drawn.
- Season and mosaic hours are still counted every half hour; tonight's are walked by the minute.
- Rules are written anew in TypeScript; no telescopeyoke code is copied.

## Out of scope

- Measuring the skyline from a phone panorama.
- More than one site. The skyline is not cleared when the site moves; Settings says to draw it again.
- Refraction, which lifts a target at 10° by about a tenth of a degree.

## Requirements

| ID | Pattern | Requirement |
|----|---------|-------------|
| SKL-001 | Ubiquitous | The system shall count a target as up only while it is above both the lowest altitude and the skyline at its bearing, in every plan; with no horizon saved, the lowest altitude is 30° and there is no skyline. |
| SKL-002 | Unwanted | If a horizon, a horizon file or an export asked for is invalid, out of range or empty, then the system shall refuse it with the reason and leave the saved horizon as it was. |
| SKL-003 | Event | When the user draws, types or clears points of the skyline, the system shall show them on a chart that joins across north, and shall save them only when asked. |
| SKL-004 | Event | When the user imports or exports a horizon file, the system shall read or write a bearing from true north and a height on each line, and the file written shall nowhere be lower than the skyline. |
| SKL-005 | Ubiquitous | The system shall give, for each target suggested for tonight, the stretches of the dark window when it is up, to the minute, and when and how high it stands highest, in the time of the screen. |
| SKL-006 | Event | When the Sky planner is opened for a night, the system shall list the catalogue targets that are up in its dark window with their times, Messier objects first and the highest first in each group, and let the user find any of them by any of its names. |
| SKL-007 | Ubiquitous | The Sky planner's altitude curve shall show the height the target must clear at each moment. |
