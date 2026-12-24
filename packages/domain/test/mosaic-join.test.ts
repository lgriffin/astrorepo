import { describe, expect, it } from 'vitest'
import {
  afterInterruption,
  explainSirilFailure,
  joinBytes,
  joinedFile,
  joinedName,
  joinManifest,
  joinScript,
  JOIN_PROGRESS_KEY,
  mosaicFolderName,
  panelCopyName,
  placedNumbers,
  placePanelScript,
  planJoins,
  runToolOf,
  sharesSky,
  touchingPanels,
  type JoinCandidate,
  type JoinPanel,
  type SolvedField
} from '@astro/domain'

/** A Seestar field, 0.717° wide and 1.275° high, at RA `ra`, Dec `dec`. */
const field = (ra: number, dec = 0, over: Partial<SolvedField> = {}): SolvedField => ({ raDeg: ra, decDeg: dec, rotationDeg: 0, scaleArcsec: 2.39, widthPx: 1080, heightPx: 1920, ...over })
const master = (panelId: string | null, ra: number, over: Partial<JoinCandidate> = {}): JoinCandidate => ({
  path: `D:/m/${panelId}.fit`,
  targetId: 'm31',
  panelId,
  refused: null,
  filter: 'Ha',
  field: field(ra),
  exposureSec: 3600,
  frames: 360,
  channels: 1,
  sizeBytes: 1000,
  ...over
})
const GRID = ['R1C1', 'R1C2', 'R1C3']
/** Three panels 0.6° apart, each overlapping the next by about a sixth. */
const three = () => [master('R1C1', 10), master('R1C2', 10.6), master('R1C3', 11.2)]
const panel = (panelId: string, ra: number, over: Partial<JoinPanel> = {}): JoinPanel => ({ panelId, path: `D:/m/${panelId}.fit`, targetId: 'm31', field: field(ra), exposureSec: 3600, frames: 360, sizeBytes: 1000, ...over })

describe('what can be joined', () => {
  it('[MPJ-001, MPJ-002] Given a master on every panel, When the joins are planned, Then one picture takes them all in the grid order with nothing missing', () => {
    const { joins, leftOut } = planJoins(three().reverse(), GRID)
    expect(leftOut).toEqual([])
    expect(joins).toHaveLength(1)
    expect(joins[0]).toMatchObject({ key: 'ha|1|2.39', filter: 'Ha', scaleArcsec: 2.39, missing: [], leftOut: [] })
    expect(joins[0].panels.map(p => p.panelId)).toEqual(GRID)
    expect(joins[0].panels[0]).toEqual(panel('R1C1', 10))
    expect(joins[0].neededBytes).toBe(3 * (1000 + 1080 * 1920 * 12 * 5))
    expect(joinBytes([])).toBe(0)
  })

  it('[MPJ-002] Given several masters on one panel, When planned, Then the deepest goes in and each other one says which was used', () => {
    const { joins } = planJoins([...three(), master('R1C1', 10, { path: 'D:/m/deep.fit', exposureSec: 7200 }), master('R1C1', 10, { path: 'D:/m/unknown.fit', exposureSec: null, frames: null })], GRID)
    expect(joins[0].panels[0]).toMatchObject({ path: 'D:/m/deep.fit', exposureSec: 7200 })
    expect(joins[0].leftOut).toEqual([
      { path: 'D:/m/R1C1.fit', panelId: 'R1C1', why: 'R1C1 uses deep.fit, which has at least as much exposure.' },
      { path: 'D:/m/unknown.fit', panelId: 'R1C1', why: 'R1C1 uses deep.fit, which has at least as much exposure.' }
    ])
  })

  it('[MPJ-002] Given masters of equal exposure, When planned, Then more frames wins, then the first path', () => {
    const pick = (...rivals: Partial<JoinCandidate>[]) => planJoins([...rivals.map(r => master('R1C1', 10, r)), master('R1C2', 10.6)], GRID).joins[0].panels[0].path
    expect(pick({ path: 'a.fit', frames: 10 }, { path: 'b.fit', frames: 20 })).toBe('b.fit')
    expect(pick({ path: 'a.fit', frames: null }, { path: 'b.fit', frames: 1 })).toBe('b.fit')
    expect(pick({ path: 'b.fit' }, { path: 'a.fit' })).toBe('a.fit')
  })

  it('[MPJ-002] Given masters of two filters, scales or colour kinds, When planned, Then each makes its own picture, most panels first', () => {
    const oiii = three().slice(0, 2).map(c => ({ ...c, path: `${c.path}.oiii`, filter: 'OIII' }))
    const wide = three().slice(0, 2).map(c => ({ ...c, path: `${c.path}.wide`, field: field(c.field?.raDeg ?? 0, 0, { scaleArcsec: 2.6 }) }))
    const colour = three().slice(0, 2).map(c => ({ ...c, path: `${c.path}.osc`, channels: 3 }))
    const { joins } = planJoins([...oiii, ...wide, ...colour, ...three()], GRID)
    expect(joins.map(j => [j.key, j.panels.length])).toEqual([
      ['ha|1|2.39', 3],
      ['ha|1|2.60', 2],
      ['ha|3|2.39', 2],
      ['oiii|1|2.39', 2]
    ])
    expect(joins[1].missing).toEqual(['R1C3'])
  })

  it('[MPJ-002] Given the same filter spelt two ways, no filter, and scales a little apart, When planned, Then they count as the same', () => {
    const near = [master('R1C1', 10, { filter: ' ha ' }), master('R1C2', 10.6, { field: field(10.6, 0, { scaleArcsec: 2.5 }) })]
    expect(planJoins(near, GRID).joins).toHaveLength(1)
    expect(planJoins([master('R1C1', 10, { filter: null, channels: null }), master('R1C2', 10.6, { filter: ' ', channels: null })], GRID).joins[0]).toMatchObject({ filter: 'No filter', key: '|?|2.39' })
    // Exactly 5% apart is still the same scale; past it is not.
    const at = (scaleArcsec: number) => planJoins([master('R1C1', 10, { field: field(10, 0, { scaleArcsec: 2 }) }), master('R1C2', 10.4, { field: field(10.4, 0, { scaleArcsec }) })], GRID).joins.length
    expect([at(2.1), at(2.11)]).toEqual([1, 0])
  })

  it('[MPJ-001] Given masters not placed, not solved or refused, When planned, Then they are not used and each says why', () => {
    const { joins, leftOut } = planJoins([...three(), master(null, 50, { path: 'far.fit' }), master('R1C1', 10, { path: 'dark.fit', field: null }), master('R1C2', 10.6, { path: 'weak.fit', refused: 'Check it.' })], GRID)
    expect(joins[0].leftOut).toEqual([])
    expect(leftOut).toEqual([
      { path: 'far.fit', panelId: null, why: 'It is on no panel of this mosaic.' },
      { path: 'dark.fit', panelId: 'R1C1', why: 'It is not plate solved yet.' },
      { path: 'weak.fit', panelId: 'R1C2', why: 'Check it.' }
    ])
  })

  it('[MPJ-003] Given a panel whose master touches none of the others, When planned, Then it is not joined and says why', () => {
    const [a, b, c] = three()
    const apart = planJoins([a, b, { ...c, field: field(14) }], GRID)
    expect(apart.joins[0].panels.map(p => p.panelId)).toEqual(['R1C1', 'R1C2'])
    expect(apart.joins[0].missing).toEqual(['R1C3'])
    expect(apart.joins[0].leftOut).toEqual([{ path: c.path, panelId: 'R1C3', why: 'It does not overlap the panels that are joined, so its sky cannot be matched to theirs.' }])
  })

  it('[MPJ-003] Given fewer than two touching masters, When planned, Then there is no join and every master is not joined with its reason', () => {
    const alone = planJoins([master('R1C1', 10), master('R1C1', 10, { path: 'old.fit', exposureSec: 1 })], GRID)
    expect(alone.joins).toEqual([])
    expect(alone.leftOut).toEqual([
      { path: 'D:/m/R1C1.fit', panelId: 'R1C1', why: 'No other panel has a master with the same filter and pixel scale yet.' },
      { path: 'old.fit', panelId: 'R1C1', why: 'R1C1 uses R1C1.fit, which has at least as much exposure.' }
    ])
    const [a, , c] = three()
    const apart = planJoins([a, c], GRID)
    expect(apart.joins).toEqual([])
    expect(apart.leftOut.map(l => l.why)).toEqual(Array(2).fill('It overlaps no other panel with the same filter and pixel scale.'))
    expect(planJoins([], GRID)).toEqual({ joins: [], leftOut: [] })
  })

  it('[MPJ-003] Given fields that overlap, only brush, or lie far apart, When asked whether they share sky, Then only a real overlap counts', () => {
    expect(sharesSky(field(10), field(10.6))).toBe(true)
    expect(sharesSky(field(10), field(10.714))).toBe(false) // 0.4% of the width in common
    expect(sharesSky(field(10), field(11))).toBe(false)
    expect(sharesSky(field(10), field(190))).toBe(false)
    expect(sharesSky(field(359.8), field(0.2))).toBe(true)
  })

  it('[MPJ-003] Given two groups that do not meet, When the touching panels are found, Then the larger is kept in order, and of two the same size the first', () => {
    const at = (...ras: number[]) => ras.map((ra, i) => ({ id: i, field: field(ra) }))
    expect(touchingPanels(at(20, 11.2, 10, 10.6)).map(p => p.id)).toEqual([1, 2, 3])
    expect(touchingPanels(at(20, 20.6, 10, 10.6)).map(p => p.id)).toEqual([0, 1])
    expect(touchingPanels([])).toEqual([])
  })
})

describe('what Siril runs', () => {
  it('[MPJ-006] Given a panel, When its script is written, Then Siril 1.4 places its copy near its solved position at its solved scale and saves it as the next image', () => {
    const script = placePanelScript(panel('R1C1', 10.123456, { field: field(10.123456, -5.5) }), 'panel_01.fit', 3)
    expect(script.split('\n')).toEqual(['requires 1.4.0', 'load panel_01.fit', 'platesolve 10.12346,-5.50000 -focal=258.91 -pixelsize=3', 'save s_00003', ''])
    // The focal length and pixel size make the solved scale again.
    expect((206.265 * 3) / 258.91).toBeCloseTo(2.39, 3)
  })

  it('[MPJ-006] Given placed panels, When the join is written, Then their skies are levelled, laid on one sky and stacked with matched overlaps and soft edges', () => {
    const lines = joinScript([panel('R1C1', 10), panel('R1C2', 10.6)]).split('\n')
    expect(lines).toEqual([
      'requires 1.4.0',
      'seqsubsky s_ 1',
      'seqplatesolve bkg_s_ 10.30000,0.00000 -focal=258.91 -pixelsize=3 -nocache',
      'seqapplyreg bkg_s_ -framing=max',
      'stack r_bkg_s_ rej 3 3 -norm=addscale -maximize -overlap_norm -feather=200 -weight=nbstack -output_norm -32b -out=joined',
      ''
    ])
  })

  it('[MPJ-006] Given one master that does not say how many frames it has, When the join is written, Then no panel is weighted', () => {
    for (const frames of [null, 0]) expect(joinScript([panel('R1C1', 10), panel('R1C2', 10.6, { frames })])).not.toContain('-weight')
  })

  it('[MPJ-006] Given masters with any FITS ending, When copied, Then each takes a plain name that needs no quoting', () => {
    expect(panelCopyName('D:/M 31/Panel "1".FITS', 0)).toBe('panel_01.fits')
    expect(panelCopyName('D:/x/a.fts', 11)).toBe('panel_12.fts')
    expect(panelCopyName('D:/x/a', 1)).toBe('panel_02.fit')
  })

  it('[MPJ-006] Given the run folder after Siril, When its files are read, Then the images laid on the sky and the picture are found by name', () => {
    const names = ['r_bkg_s_00010.fit', 'r_bkg_s_00002.fits', 'bkg_s_00003.fit', 'r_bkg_s_.seq', 'joined.fit.fz', 's_00001.fit', 'xr_bkg_s_00004.fit', 'r_bkg_s_00005.fit.tmp']
    expect(placedNumbers(names)).toEqual([2, 10])
    expect(joinedFile(names)).toBe('joined.fit.fz')
    expect(joinedFile(['joined.seq', 'unjoined.fit', 'joined.fit.tmp'])).toBeNull()
    expect(joinedFile(['joined.fts'])).toBe('joined.fts')
  })

  it('[MPJ-007] Given an old Siril, When it refuses the script, Then the failure says to update it', () => {
    expect(explainSirilFailure('log: A newer version (>= 1.4.0) of Siril is required in order to run this script: please update your installation.')?.reason).toBe('This Siril is older than the script needs.')
    expect(runToolOf('join')).toBe('siril')
  })

  it('[MPJ-012] Given a join stopped part way by the app closing, When it is queued again, Then it starts from the beginning', () => {
    const progress = { step: 2, of: 4, key: JOIN_PROGRESS_KEY, label: null }
    expect(afterInterruption({ attempts: 1, progress }).note).toBe('The app closed while it ran, so it starts again from the beginning.')
    expect(afterInterruption({ attempts: 1, progress: { ...progress, key: 'abc' } }).note).toContain('carries on from step 3 of 4')
  })
})

describe('names and the record', () => {
  it('[MPJ-008] Given a mosaic, When its picture and folder are named, Then the names are plain and say the mosaic, filter, revision and panels', () => {
    expect(joinedName('M 31: outer/halo', 'Ha 7nm', 3, 4)).toBe('M_31_outer_halo_Ha_7nm_r3_4panels')
    expect(joinedName('..', 'No filter', 1, 2)).toBe('mosaic_r1_2panels')
    expect(mosaicFolderName('../M 31.', '01HX/9')).toBe('M_31-01HX_9')
    expect(mosaicFolderName('★', 'w1')).toBe('mosaic-w1')
  })

  it('[MPJ-008] Given a finished join, When its record is made, Then it names every master that went in, every one left out, and the commands run', () => {
    const panels = [panel('R1C1', 10), panel('R1C2', 10.6)]
    const leftOut = [{ path: 'x.fit', panelId: null, why: 'It is not plate solved yet.' }]
    const task = { workspaceId: 'w1', workspaceName: 'M 31', revision: 2, filter: 'Ha', program: 'siril-cli', folder: 'D:/w', name: 'M_31', panels, leftOut: [] }
    const record = joinManifest({ task, file: 'D:\\w\\M_31.fit', job: { id: 'j1', title: 'Join' }, finishedAt: new Date('2026-12-24T03:00:00Z'), script: 'requires 1.4.0\nseqsubsky s_ 1\n', panels, leftOut })
    expect(record).toEqual({
      format: 'astrorepo-mosaic-manifest',
      version: 1,
      result: { file: 'M_31.fit' },
      mosaic: { id: 'w1', name: 'M 31', revision: 2 },
      filter: 'Ha',
      job: { id: 'j1', title: 'Join', finishedAt: '2026-12-24T03:00:00.000Z' },
      siril: { program: 'siril-cli', script: ['requires 1.4.0', 'seqsubsky s_ 1'] },
      panels: [
        { panelId: 'R1C1', source: 'D:/m/R1C1.fit', exposureSec: 3600, frames: 360 },
        { panelId: 'R1C2', source: 'D:/m/R1C2.fit', exposureSec: 3600, frames: 360 }
      ],
      leftOut
    })
  })
})
