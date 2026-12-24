# 048 Overnight batch: requirements

Leigh asked (24 December 2026) for "a cron like scheduler to control siril and setup overnight
runs". The job runner (spec 016) already starts Siril in a nightly window, so the plan agreed that
day builds on it: a batch chosen from what is ready to stack rather than a clock-based schedule.
Leigh: "Yes build it and include success and logs I'll try it then".

## What this slice delivers

- **Plan tonight's run** on Jobs (and from Ready to process on Home): every target ready to stack
  or restack, with its script, its space and when it would start. What can run is ticked while the
  disk has room for all of it; the ticked stacks queue together.
- **Last overnight run** on Jobs, and on Home while it is fresh: how many succeeded, and for each
  stack whether it succeeded or failed, why, what it published, and its log with a Copy log button.
- The PC is kept from going to sleep by itself while a batch waits for the coming window.

## What it leaves out

- Post-processing after each stack, starting the app from Windows Task Scheduler
  ([#25](https://github.com/lgriffin/astrorepo/issues/25)) and standing rules ("each night, stack
  anything with two new hours") are the next slices.
- Siril has not yet run a batch on a real PC ([#31](https://github.com/lgriffin/astrorepo/issues/31)).
  Start times are predictions from past runs, or a first-run guess.
- A stack made in the work area is not indexed, so Home can still call its target never stacked.
  The planner knows about it from Jobs and leaves it unticked.

## Planning

| ID | Pattern | Requirement |
|----|---------|-------------|
| OVN-001 | Event | When the user plans tonight's run, the system shall list every target ready to stack or restack (one entry per filter for mono lights) with the recommended stock script and the space it needs, and tick those that can be queued, in order, while the disk has room for all of them. |
| OVN-002 | Unwanted | If a listed target cannot be stacked (no raw folder, frames that cannot be read, no fitting script, missing calibration, not enough space, or a stack already queued or running), then the system shall not let it be ticked and shall say why, without hiding the other targets. |
| OVN-003 | Unwanted | If the ticked stacks together with the stacks and mosaic joins already in Jobs need more space than the work area's disk has free, or the disk does not report it, then the system shall not queue them and shall say how much is short or that it is unknown. |
| OVN-004 | Event | When the ticked stacks change, the system shall predict when each would start and finish by the job runner's own rules, and say how many the next run window has time to start. |
| OVN-010 | State | While astrorepo's own run has stacked a target and no light has been captured since that run started, the system shall leave it unticked and say when it was stacked. |

## Queueing and running

| ID | Pattern | Requirement |
|----|---------|-------------|
| OVN-005 | Event | When the user queues the ticked stacks, the system shall work each out again and queue them as one batch, for the run window or to run as soon as possible. |
| OVN-006 | Unwanted | If one stack of the batch is refused, then the system shall queue the others and name the refused one with its reason. |
| OVN-009 | State | While a batch waits for a run window that is open or opens within 12 hours, the desktop app shall keep the PC from going to sleep by itself. |

## The report

| ID | Pattern | Requirement |
|----|---------|-------------|
| OVN-007 | Ubiquitous | The system shall show the latest batch that has started, else the latest queued, with how many stacks succeeded and, for each, its outcome, when it ran, a failure's reason, the stacks it published and its log. |
| OVN-008 | Unwanted | If Siril ends without an error but no stack appears, then the system shall not count the run as succeeded. |
| OVN-011 | State | While a batch has started and is not done, or was done no more than three days ago, Home shall show its report. |
