# 018 Gentle scan: requirements

Leigh scanned his library on the Windows PC and the machine locked up until he killed the app.
The scan ran as one uninterrupted block on the app's main process: it walked every folder, read
every FITS header and wrote over a million header rows without once letting the app, or the PC,
take a turn. On a synthetic library of 20,000 Seestar subs that was one 85-second freeze; a real
library several times larger, on a spinning disk or the NAS, froze for far longer.

Time is not the constraint on a big library; staying out of the way is. This slice makes the scan
slow and gentle on purpose, rather than fast and greedy.

## What this slice delivers

- **The scan runs in the background, paced.** The walk, the header reads and the database writes
  happen a small piece at a time. The scan works in slices of at most 25 ms and rests between them
  so it uses no more than 40% of the time, leaving the app, the disk and the CPU for everything
  else. One file is read at a time, so the disk or the NAS is never flooded.
- **Live counts.** The Library page shows files found, read of how many new or changed, unchanged
  and unreadable, instead of a spinner that might mean anything.
- **Cancel, and carry on later.** The Library page has Cancel. Files read before the cancel stay
  indexed, so the next scan reads only what the cancelled one did not reach (ING-008 does this:
  an indexed file whose size and modified time are unchanged is not read again).
- **A ceiling on header reads.** A file named `.fit` that has no END card is given up on after
  200 header blocks (576 KB) instead of being read to its end.
- **Cheaper writes.** Row ids for headers come from a monotonic ULID factory: `ulid()` drew fresh
  randomness for each of the million ids and cost two thirds of the scan's time. SQLite runs with
  `synchronous = NORMAL`, which is safe with WAL.

## Changes to the blueprint

- **ING-007 lands now**, without the NAS core-api. The counts come from the desktop scan itself.
- **Pause is Cancel.** Because a rescan skips everything already read, cancelling and scanning
  again later is a pause that survives closing the app. A separate Pause button would add state
  without adding anything a user could do.
- **No worker thread yet.** Moving the scan to a worker thread would need its own database
  connection and its own build entry in electron-vite. Pacing keeps the main process responsive
  without either; a worker can follow if a real library shows it is needed.

## Follow-up: no silent steps (ING-016)

On a big library the Library page still sat on "Searching for target folders..." for a long time
with nothing moving: discovery walks and sizes every file in raw/ before the FITS index starts, and
checking found files for changes, linking them and saving targets reported nothing either. Every
step now shows a count that grows (folders looked in, files counted and the folder it is opening;
files checked of found; targets saved of how many), and the scan shows how long it has run.

Timing Leigh's library found the real stall: on D: a folder not opened for a while took up to
5.5 s to list (4 entries), while checking 955 files' sizes took 0.1 s in all. The pacer counted
that wait as work and then rested 1.5 times as long again, so each cold folder cost about 2.5 times
the disk's own delay with nothing on screen changing. Waiting on the disk never held the app up, so
a rest is now capped at 250 ms (NFR-022); short slices of real work are paced exactly as before.

Reading headers is not bound by the disk. Each file costs one 2,880-byte block; on Leigh's drive the
read usually takes 10 to 30 ms, with a rare stall of a second or more. The real scan, run over a copy
of his index, read the last 9,096 headers at 44 ms a file, and inside the app on cached files at
1.2 ms a file, so the scan, the pacing and the database writes add almost nothing. One run in the app
crawled at about 620 ms a file for two hours; the cause was outside the scan, most likely other work
on the same drive, and could not be reproduced. The count now moves with every file read rather than
every twenty, and checking and reading show the time left at the rate kept so far, so a slow drive
shows as a slow count rather than a stuck one.

The reading line called the files kept from earlier scans "unchanged", next to the count of files
still to read, and that read as work left to do. It now says they are already indexed and not read
again: "Reading new or changed files: 11,521 of 20,692 · 19,978 already indexed, not read again".

## Ingest

| ID | Pattern | Requirement |
|----|---------|-------------|
| ING-007 | Event | When a library or folder scan is running, the system shall report the files found, the new or changed files to read and how many have been read, the unchanged files kept, and the files set aside as unreadable. |
| ING-014 | Event | When the user cancels a running scan, the system shall stop at its next checkpoint, keep every file it has already indexed, and report the scan as cancelled. |
| ING-015 | Unwanted | If a file's header has no END card within its first 200 blocks, then the system shall treat the file as unreadable without reading the rest of it. |
| ING-016 | Event | When a home folder scan is running, the system shall show how long it has run, the folder it is opening, and, for every step (looking for target folders, finding FITS files, checking them for changes, reading headers, linking them to targets and saving targets), a count that grows with every item the step finishes and, once the rate is known, the time the step has left, so that no step of a long scan looks like a hang. |

## Non-functional

| ID | Pattern | Requirement |
|----|---------|-------------|
| NFR-013 | Ubiquitous | The system shall scan in slices of work separated by rests, so that it never holds the app's main process for a whole scan and uses at most the configured share of the time, and shall run at most one scan of any folder at once. |
| NFR-022 | Ubiquitous | The system shall rest no longer than the configured cap after any slice, so that time spent waiting for a slow disk is not repaid with a rest longer than the cap. |
