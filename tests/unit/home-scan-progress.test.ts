import { describe, it, expect } from 'vitest'
import { discoveryText, elapsedText, fileCountsText, finishingText, stepSecondsLeft } from '../../src/shared/home-scan'
import type { ScanFileCounts } from '../../src/shared/types'

const counts = (over: Partial<ScanFileCounts>): ScanFileCounts => ({
  step: 'finding', stepStartedAt: 0, filesFound: 0, filesChecked: 0, filesToRead: 0, filesRead: 0, filesUnchanged: 0, quarantined: 0, secondsLeft: null, ...over
})

describe('home scan progress words', () => {
  it('[ING-016] Given a running scan, When its time is shown, Then seconds, minutes and hours read plainly', () => {
    expect(elapsedText(0)).toBe('0 s')
    expect(elapsedText(42_900)).toBe('42 s')
    expect(elapsedText(185_000)).toBe('3 min 05 s')
    expect(elapsedText(3_720_000)).toBe('1 h 02 min')
    expect(elapsedText(-5)).toBe('0 s')
  })

  it('[ING-016] Given a phase looking for target folders, When shown, Then it names the folders and files counted and where it is', () => {
    expect(discoveryText({ foldersSearched: 0, filesCounted: 0, currentFolder: null })).toBe('Looking for target folders…')
    expect(discoveryText({ foldersSearched: 1, filesCounted: 1, currentFolder: null })).toBe('Looked in 1 folder, counted 1 file')
    expect(discoveryText({ foldersSearched: 12, filesCounted: 3400, currentFolder: 'M 31' }))
      .toBe(`Looked in 12 folders, counted ${(3400).toLocaleString()} files · now in M 31`)
  })

  it('[ING-016] Given a FITS index running, When shown, Then each step names its own growing count', () => {
    expect(fileCountsText(null)).toBe('Starting to index FITS files…')
    expect(fileCountsText(counts({ filesFound: 500 }))).toBe('Finding FITS files: 500 so far')
    expect(fileCountsText(counts({ step: 'checking', filesFound: 900, filesChecked: 300 }))).toBe('Checking for changes: 300 of 900 files')
    expect(fileCountsText(counts({ step: 'reading', filesToRead: 40, filesRead: 20, filesUnchanged: 860, quarantined: 2 })))
      .toBe('Reading new or changed files: 20 of 40 · 860 already indexed, not read again · 2 unreadable')
    expect(fileCountsText(counts({ step: 'reading', filesToRead: 0 }))).toBe('Reading new or changed files: 0 of 0')
    expect(fileCountsText(counts({ step: 'linking', filesFound: 900 }))).toBe('Linking 900 files to targets…')
  })

  it('[ING-016] Given a long step under way, When its time left is asked for, Then it follows the rate so far', () => {
    // 320 of 20,692 headers in 10 minutes from a hard disk: about 10 h 37 min to go.
    expect(stepSecondsLeft(320, 20_692, 0, 600_000)).toBeCloseTo(38_197.5, 1)
    expect(stepSecondsLeft(100, 400, 0, 60_000)).toBe(180)
  })

  it('[ING-016] Given too little done or nothing left, When time left is asked for, Then it says nothing rather than guess', () => {
    expect(stepSecondsLeft(4, 100, 0, 60_000)).toBeNull()
    expect(stepSecondsLeft(50, 100, 0, 9_999)).toBeNull()
    expect(stepSecondsLeft(100, 100, 0, 60_000)).toBeNull()
  })

  it('[ING-016] Given reading with the scan’s estimate and checking with a clock, When shown, Then each count carries its time left; without either it does not', () => {
    expect(fileCountsText(counts({ step: 'reading', filesToRead: 400, filesRead: 100, secondsLeft: 180 })))
      .toBe('Reading new or changed files: 100 of 400 · about 3 minutes left')
    expect(fileCountsText(counts({ step: 'reading', filesToRead: 400, filesRead: 100 }), 60_000)).toBe('Reading new or changed files: 100 of 400')
    const checking = counts({ step: 'checking', filesFound: 400, filesChecked: 100 })
    expect(fileCountsText(checking, 60_000)).toBe('Checking for changes: 100 of 400 files · about 3 minutes left')
    expect(fileCountsText(checking)).toBe('Checking for changes: 100 of 400 files')
  })

  it('[ING-016] Given the phases done, When targets are saved, Then it counts them, and says nothing before', () => {
    expect(finishingText({ finishing: null })).toBeNull()
    expect(finishingText({ finishing: { done: 3, of: 41 } })).toBe('Saving targets: 3 of 41')
  })
})
