import { expect } from 'vitest'
import { makeNightReports, type NightReportResult } from '@astro/application'
import { FakeFrameMeasurer, FixedClock, FixedGradeLimits, InMemoryFrameGradeStore, measurement } from '@astro/testkit'
import { defineSteps } from '@astro/testkit/bdd'

class Night {
  readonly store = new InMemoryFrameGradeStore()
  readonly measurer = new FakeFrameMeasurer()
  readonly reports = makeNightReports({ store: this.store, measurer: this.measurer, limits: new FixedGradeLimits(), clock: new FixedClock(new Date('2026-01-11T08:00:00Z')) })
  result: NightReportResult | null = null
  private at = Date.UTC(2026, 0, 10, 21)
  private n = 0

  add(count: number, seconds: number, starCount: number) {
    for (let i = 0; i < count; i++) {
      const path = `/m42/L_${++this.n}.fit`
      this.store.add('m42', { fileId: `f${this.n}`, path, capturedAt: new Date(this.at), filter: 'L', exposureSec: seconds })
      this.measurer.set(path, measurement({ starCount }))
      this.at += seconds * 1000
    }
  }

  wait(minutes: number) {
    this.at += minutes * 60_000
  }

  minutes(bucket: string) {
    return (this.result?.report?.buckets.find(b => b.bucket === bucket)?.seconds ?? 0) / 60
  }
}

export const nightSteps = defineSteps(() => new Night(), ({ Given, When, Then }) => {
  Given('{int} clear lights and then {int} cloudy lights of {int} s', (w, clear: number, cloudy: number, seconds: number) => {
    w.add(clear, seconds, 400)
    w.add(cloudy, seconds, 40)
  })
  Given('{int} more clear lights {int} minutes later', (w, count: number, minutes: number) => {
    w.wait(minutes)
    w.add(count, 60, 400)
  })
  When('I measure the night and open its report', async w => {
    while ((await w.reports.measure('2026-01-10')).remaining > 0);
    w.result = await w.reports.report()
  })
  When('I open the report without measuring', async w => {
    w.result = await w.reports.report()
  })
  Then('{int} min are usable and {int} min went to {string}', (w, usable: number, other: number, bucket: string) => {
    expect([w.minutes('usable'), w.minutes(bucket)]).toEqual([usable, other])
  })
  Then('there is one gap of {int} min that is {string}', (w, minutes: number, reason: string) => {
    expect(w.result?.report?.gaps.map(g => [g.seconds / 60, g.reason])).toEqual([[minutes, reason]])
  })
})
