# Where did last night go?

**Data, Night report** takes one night's lights and says how much of the time you captured is
usable, and what the rest went to. Home shows the same for the latest night, for three days after it.

A light has to be measured before it can be judged, so a new night opens with **Measure lights**.
Measuring reads the files and never changes them. You can stop it and carry on later. Until then
those lights are listed as not measured, never as usable.

## What each line means

| Line | What was seen | What it likely means |
|---|---|---|
| Usable | Within every limit | Kept for stacking |
| Cloud or haze | Far fewer stars than the best frames | Cloud, haze or dew |
| Bright sky | The stars are there, the sky much brighter | The Moon, dawn or a light |
| Trailed | Stars drawn out | Wind, a bump or tracking |
| Soft | Stars much wider than in the best frames | Focus, seeing or dew |
| Left out by you | Rejected by hand, no limit failed | Your choice |

A light that failed several limits is counted once, on the highest line in this table that fits.
These are the same grades a stack uses, so the report never disagrees with what goes to Siril. The
limits are in **Settings, Frame grading**, and your own keep or reject wins.

## Gaps with no frames

A gap is a stretch at least five minutes longer than the usual time between that camera's frames.
The report says when the target, filter or exposure changed across it, or when the frames beside it
were dimmed by cloud. Otherwise the files do not say why. A Seestar or Vespera may have paused,
refocused, or thrown away frames it could not align. Two scopes running at once are looked at apart.

## What it does not know

- Times come from each file's DATE-OBS, and a night runs from noon to noon UTC.
- A frame the scope never saved is only seen as a gap.
- If the whole night was cloudy, its best frames are cloudy too, so it can look better than it was.
