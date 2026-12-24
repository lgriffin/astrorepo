# 051 Joining a mosaic's panels: requirements

The third of the three ideas from [telescopeyoke](https://github.com/Ryan-Clinton/telescopeyoke)
that Leigh asked for (24 December 2026). A mosaic's page said which panels were covered and how
deep, but nothing put the panels' masters together.

## What this slice delivers

- **Join the panels** on a mosaic's page. For each filter it lists the master each panel gives, the
  panels with none, the masters left out and why, and the disk a join needs.
- **Join N panels** queues it in Jobs like a stack, for the run window or as soon as possible.
- The finished picture is saved in the work area under `mosaics/`, linear, with a record beside it of
  every master that went in, every one left out and the commands Siril ran.

## Decisions

- Siril 1.4 or later: it is the first with matched overlaps and faded edges for mosaics. An older one
  stops at the script's first line and the job says to update it.
- Each panel is placed on the sky by a Siril run of its own, so one that fails is left out by name.
- One master per panel, the one with the most exposure: the app cannot tell whether two masters of a
  panel share frames, and joining both would count those twice. Leave a master out on the mosaic's page
  to use the next one.
- Panels are weighted by how many frames each master has, and only when every master says.
- Colour is never joined with mono, nor pixel scales more than 5% apart.
- The recipe follows Siril's documented mosaic workflow and what telescopeyoke learned running it; no
  telescopeyoke code is copied.

## Out of scope

- Cropping the ragged edge, stretching, and combining the filters' pictures into one.
- Several nights' masters of one panel stacked together. Stack the panel's lights together instead.
- Masters whose sky was taken off below zero: Siril refuses to level those, and the job shows its log.

## Not yet checked

One join was run end to end in Siril 1.4.0 (release candidate 2, Linux) on four made-up, already solved
masters; the rest of the commands were checked against the source of Siril 1.4.0. Real masters, solving a
master inside the join, and Windows are untested. `-norm=addscale` was compared with `-norm=add` there:
on clean masters it left steps of about 1% of the glow, against up to 17% when brightness scales differ.

## Requirements

| ID | Pattern | Requirement |
|----|---------|-------------|
| MPJ-001 | Ubiquitous | The system shall show, for each picture a mosaic's masters can make, the master each panel gives with its exposure, the panels with none, the disk it needs, and every master left out with the reason. |
| MPJ-002 | Ubiquitous | The system shall join only masters of one filter, one pixel scale and one kind (colour or mono) whose place on the mosaic is accepted, and of several on one panel only the one with the most exposure. |
| MPJ-003 | Ubiquitous | The system shall join only panels that hang together, each overlapping another, and shall offer no join of fewer than two. |
| MPJ-004 | Event | When the user confirms a join, the system shall work its plan out again and queue it as a job, for the run window or as soon as possible. |
| MPJ-005 | Unwanted | If Siril is not found, the disk is short or does not report its space, a join of the mosaic is already queued or running, or its masters are gone, then the system shall refuse the join with the reason, and shall show a single master missing from the disk as left out before the user confirms. |
| MPJ-006 | Event | When a join runs, the system shall work on copies in the mosaic's own folder of the work area, refuse to run when that folder or one above it in the work area is a link, place each panel on the sky, match the panels' skies where they overlap and fade their edges in, and never write to a master. |
| MPJ-007 | Unwanted | If a panel is missing or cannot be placed on the sky, then the system shall leave it out, name it in the job and the record, and fail the join when the rest are fewer than two or do not all overlap. |
| MPJ-008 | Event | When a join finishes, the system shall save its picture under a new name with a record of the masters used, those left out and the commands run, and never replace an earlier picture. |
| MPJ-009 | Unwanted | If a join fails or is cancelled, then the system shall not publish a picture, and shall say why it failed; working copies shall be removed however it ends. |
| MPJ-010 | Unwanted | If a master is a picture the app joined, then the system shall not offer it to be joined again. |
| MPJ-011 | Ubiquitous | The mosaic's page shall list its latest joins with their state, their note and the picture each saved. |
| MPJ-012 | Event | When the app starts after closing during a join, the system shall queue the join again from the beginning, or, when its picture was already published, finish it with that picture. |
