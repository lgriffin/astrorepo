import os from 'os'
import path from 'path'
import type Database from 'better-sqlite3'
import type { Worker } from 'worker_threads'
import { MESSIER_GAPS_IN_NEXT_ACTIONS, parseDec, parseRa } from '@astro/domain'
import {
  makeRepairCatalogues,
  makeArchiveTarget,
  makeDescribeObjectNumbers,
  makeCompanion,
  type Companion,
  type ExperimentDeps,
  type PostProcessingOptions,
  makeTargetHolds,
  makeDiscoverTarget,
  makeDiscoverTargets,
  makeDismissSuggestion,
  makeEstimateSirilRun,
  sourceLightPaths,
  makeFrameGrading,
  makeNightReports,
  makeGallery,
  makeFindDuplicates,
  makeJobScheduler,
  makeListNextActions,
  makeListStackingSuggestions,
  makeCheckToolHealth,
  makeCompareExperiment,
  makeCreateExperiment,
  makeDescribeExperiment,
  makeExportExperimentReport,
  makeListExperiments,
  makePreferVariant,
  makeRunExperiment,
  makeListSyqonModels,
  makeSyqonModelCache,
  makeListTools,
  makePlanPostProcessing,
  makePlanSyqon,
  makePlanForward,
  makePrepareSirilWorkspace,
  makeQueuePostProcess,
  makeQueueStack,
  makeOvernightBatch,
  makeOneAtATime,
  type StackPlaces,
  makeQueueSyqon,
  makeReportHiddenData,
  makeDescribeTargetGeometry,
  makeExportMosaicCsv,
  makeArchiveWorkspace,
  makeGridFromSolvedFile,
  editGrid,
  makeCreateWorkspace,
  makeDescribeWorkspace,
  makeExportWorkspace,
  makeListWorkspaces,
  makeSaveWorkspaceRevision,
  makePlaceCaptures,
  makeAssignCapture,
  makePreviewRevisionChanges,
  makeDescribeCoverage,
  makeListProjects,
  makeListProjectSources,
  makeCreateProject,
  makeDescribeProject,
  makeAddProjectTargets,
  makeRemoveProjectTarget,
  makeSetCompletionRule,
  makeUpdateProject,
  makeAddNewSourceMembers,
  makeExportProjectManifest,
  type DescribeCoverage,
  type FrameGrading,
  makeDescribeIntegration,
  makeDescribeMosaicIntegration,
  makeExportNextSession,
  makeWorkspaceFromTarget,
  type FrameSelection,
  type PlanMosaicForTarget,
  makeListMosaicGaps,
  makePlanMosaic,
  makePreferredSolver,
  makeQueueSolves,
  makeDescribeJoins,
  makeQueueJoin,
  makeRunJoinJob,
  makeRunSolveJob,
  makeSaveMosaicPlan,
  makePlanComet,
  makeSetCometOrbit,
  makeIdentifyTarget,
  makePlanVesperaTransfer,
  makeRunVesperaTransfer,
  makeScanVespera,
  makeVesperaCopyQueue,
  makeMessierMosaic,
  makePictureGallery,
  makeClearSkies,
  makeDescribeSkyInsight,
  makeDescribeLibraryLayout,
  makeHorizon,
  makeListUpTonight,
  makeSaveSite,
  makeChooseLibraryLayout,
  makeWeatherCache,
  type Gallery,
  type MessierMosaicService,
  type PictureGallery,
  type JobScheduler
} from '@astro/application'
import { SqliteFrameCatalogue } from './adapters/sqlite-frame-catalogue'
import { SqliteDismissalStore } from './adapters/sqlite-dismissal-store'
import { SqliteFileHashStore, SqliteFileIndex } from './adapters/sqlite-file-hashing'
import { NodeContentHasher } from './adapters/node-content-hasher'
import { NodeOutputFolder } from './adapters/node-output-folder'
import { SqliteExperimentStore } from './adapters/sqlite-experiments'
import { FtpVesperaScope } from './adapters/ftp-vespera-scope'
import { NodeIngestDisk } from './adapters/node-ingest-disk'
import { NodeVesperaMetadata } from './adapters/vespera-metadata'
import { FileVesperaTransferStore, TRANSFER_INDEX_FILE } from './adapters/file-vespera-transfers'
import { NodeSirilWorkspace } from './adapters/node-siril-workspace'
import { systemClock } from './adapters/system-clock'
import { SqliteTargetFacts } from './adapters/sqlite-target-facts'
import { AstronomyEngineEphemeris } from './adapters/astronomy-engine-ephemeris'
import { SqlitePlanningSettings, SqliteSkyQualitySettings, SqliteTargetPositions } from './adapters/sqlite-planning'
import { NodeLibraryFolders, SqliteLibraryLayoutStore } from './adapters/library-layout'
import { isAstronomicalName } from './services/astro-names'
import { useFrameReaders } from './services/fits-analyzer'
import { WorkerFrameReader } from './fits/frame-reader'
import { NodeToolHub } from './adapters/node-tool-hub'
import { SqliteStackCatalogue } from './adapters/sqlite-stack-catalogue'
import { SqliteJobSettings, SqliteJobStore } from './adapters/sqlite-jobs'
import { NodeProcessRunner } from './adapters/node-process-runner'
import { FileJobLogs } from './adapters/file-job-logs'
import { NodeMachineMonitor } from './adapters/node-machine-monitor'
import { SqliteFrameGradeStore, SqliteGradeLimits } from './adapters/sqlite-frame-grades'
import { NodeFrameMeasurer } from './adapters/node-frame-measurer'
import { NodeMemoryProbe } from './adapters/node-memory-probe'
import { NodeRunArea } from './adapters/node-run-area'
import { NodeArchiveArea } from './adapters/node-archive-area'
import { SqliteArchiveStore } from './adapters/sqlite-archive-store'
import { NodeToolProbe } from './adapters/node-tool-probe'
import { WindowsAppPathsRegistry } from './adapters/windows-app-paths'
import { SqliteMosaicStore, SqliteSolveStore } from './adapters/sqlite-sky-geometry'
import { SqliteIntegrationGoalSource, SqliteMosaicAssignmentStore, SqliteMosaicWorkspaceStore } from './adapters/sqlite-mosaic-workspace'
import { SqliteProjectSources, SqliteProjectStore } from './adapters/sqlite-projects'
import { NodeJoinArea } from './adapters/node-join-area'
import { AstapPlateSolver, SirilPlateSolver } from './adapters/node-plate-solvers'
import { NodeImagePixels } from './adapters/node-image-pixels'
import { SqliteGalleryCatalogue, SqlitePaletteStore } from './adapters/sqlite-gallery'
import { SqliteCometStore } from './adapters/sqlite-comet-store'
import { SqliteMessierCatalogue } from './adapters/sqlite-messier'
import { NodeTilePictures, type NativeThumbnailer } from './adapters/tile-pictures'
import { settingReader } from './adapters/shared/app-settings'
import { AppFolders } from './adapters/app-folders'
import { NodeScopeFiles } from './adapters/node-ftp-scope'
import { NodePictureFolder, type PictureShrinker } from './adapters/node-picture-folder'
import { SqliteObjectCatalogue } from './adapters/sqlite-object-catalogue'
import { FileCatalogueSeeds, SqliteCatalogueStore } from './adapters/catalogues'
import { rebuildFtsIndex } from './db/fts'
import { ulid } from 'ulid'
import { SqlitePictureTones } from './adapters/sqlite-picture-tones'
import { WeatherServiceSource, publicWeatherSource } from './adapters/http-weather'
import { SqliteWeatherSettings } from './adapters/sqlite-weather-settings'
import { SqliteCompanionStore } from './adapters/sqlite-companion-store'
import { nodeCompanionSecrets } from './adapters/node-companion-secrets'
import { NAV_ITEMS } from '@shared/navigation'

/** The app's clock, for hosts that stamp what they show (the IPC handlers). */
export const clock = systemClock

/** ASTAP first, Siril's own solver as the fallback (specs/024-sky-geometry). */
const plateSolvers = () => [new AstapPlateSolver(), new SirilPlateSolver()]

/** The app's data folder; the app sets it at start, tests leave the temporary default. */
let appDataDir = path.join(os.tmpdir(), 'astrorepo')

/** Puts the work area's default and the job logs under the app's data folder. The app calls this at start. */
export function useAppData(dir: string): void {
  appDataDir = dir
}

/** Where the built-in catalogues are read from; the host that starts the app says (specs/035-pi-variant, PI-005). */
let seedFolder = path.join(process.cwd(), 'data', 'catalogues')

export function useSeedFolder(folder: string): void {
  seedFolder = folder
}

/**
 * Seeds the built-in catalogues on a new install and repairs an existing one once per catalogue
 * version (specs/047-catalogue-names), then rebuilds the search index when anything changed.
 */
export function composeCatalogues(db: Database.Database) {
  const repair = makeRepairCatalogues({ seeds: new FileCatalogueSeeds(seedFolder), store: new SqliteCatalogueStore(db, systemClock), newId: ulid })
  return {
    repair: async () => {
      const result = await repair()
      if (result.ran) {
        try {
          rebuildFtsIndex(db)
        } catch {
          console.warn('FTS index rebuild skipped')
        }
      }
      return result
    }
  }
}

/** Where the app reads and writes: read-only folders, the work area and the archive. */
export function composeFolders(db: Database.Database): AppFolders {
  return new AppFolders(db, appDataDir)
}

/** One measurer for the app, so every request shares its worker thread. */
let frameMeasurer = new NodeFrameMeasurer()

/** One per app: the core is composed afresh for each request, and batches queue one after another. */
const batchQueueing = makeOneAtATime()

/** Targets an archive is working on, shared by every composition so the job runner waits for it (ARC-008). */
export const targetHolds = makeTargetHolds()

/** SyQon's model list, reused for two minutes per syqon-cli path; a health check in Settings lists afresh. */
const syqonModels = makeSyqonModelCache(() => systemClock.now().getTime(), 2 * 60_000)

/** Weather answers kept for 30 minutes, so opening Home again asks no source twice (WX-009). */
export const WEATHER_CACHE_MS = 30 * 60_000
const weatherCache = makeWeatherCache(() => systemClock.now().getTime(), WEATHER_CACHE_MS)

/** One registry reader for the app, so its short-lived lookups are shared across calls. */
const appPaths = new WindowsAppPathsRegistry()

/** Measures on worker threads from now on (NFR-014). The app calls this at start; tests measure in place. */
export function measureOnWorkers(createWorker: () => Worker): NodeFrameMeasurer {
  frameMeasurer = new NodeFrameMeasurer(createWorker)
  return frameMeasurer
}

/** Library scans read stamps and headers on reader threads from now on (NFR-023), started afresh for each scan. The app calls this at start; tests read in place. */
export function readScansOnWorkers(createWorker: () => Worker): void {
  useFrameReaders(() => new WorkerFrameReader(createWorker))
}

/** One pixel reader for the app, so the inspector's requests share its worker thread. */
let imagePixels = new NodeImagePixels()

/** Reads images for the inspector on a worker thread from now on (NFR-019). The app calls this at start; tests read in place. */
export function inspectOnWorkers(createWorker: () => Worker): NodeImagePixels {
  imagePixels = new NodeImagePixels(createWorker)
  return imagePixels
}

/** The gallery last composed, kept while the database and pixel reader stay the same. */
let gallery: { db: Database.Database; pixels: NodeImagePixels; gallery: Gallery } | null = null

/**
 * The image inspector, palettes and compare view over the index and the image files (spec 025).
 * One per database handle and pixel reader, so the catalogue it labels overlays from is read once;
 * a new handle (a reset) or inspectOnWorkers composes it afresh.
 */
export function composeGallery(db: Database.Database): Gallery {
  if (gallery?.db !== db || gallery.pixels !== imagePixels) {
    const made = makeGallery({
      pixels: imagePixels,
      catalogue: new SqliteGalleryCatalogue(db),
      palettes: new SqlitePaletteStore(db),
      clock: systemClock,
      solves: new SqliteSolveStore(db)
    })
    gallery = { db, pixels: imagePixels, gallery: made }
  }
  return gallery.gallery
}

/** How the desktop host draws JPEG and TIFF; tests leave it unset, so only PNG and FITS are drawn. */
let nativeThumbnailer: NativeThumbnailer | null = null

/** Draws JPEG and TIFF tile pictures with the host's native images from now on. The app calls this at start. */
export function drawNativeThumbnails(thumbnailer: NativeThumbnailer): void {
  nativeThumbnailer = thumbnailer
}

/** The Messier mosaic last composed, kept so its drawn pictures survive between requests. */
let messier: { db: Database.Database; pixels: NodeImagePixels; native: NativeThumbnailer | null; mosaic: MessierMosaicService } | null = null

/**
 * The Messier mosaic over the catalogue, the index and the image files (spec 032). One per
 * database handle, pixel reader and thumbnailer, so pictures drawn once are not drawn again.
 */
export function composeMessier(db: Database.Database): MessierMosaicService {
  if (messier?.db !== db || messier.pixels !== imagePixels || messier.native !== nativeThumbnailer) {
    const mosaic = makeMessierMosaic({
      messier: new SqliteMessierCatalogue(db),
      frames: new SqliteFrameCatalogue(db),
      pictures: new NodeTilePictures(imagePixels, nativeThumbnailer),
      settings: new SqlitePlanningSettings(db),
      ephemeris: new AstronomyEngineEphemeris(),
      clock: systemClock
    })
    messier = { db, pixels: imagePixels, native: nativeThumbnailer, mosaic }
  }
  return messier.mosaic
}

const gradingDeps = (db: Database.Database) => ({ store: new SqliteFrameGradeStore(db), measurer: frameMeasurer, limits: new SqliteGradeLimits(db), clock: systemClock })

/** Frame grading over the index and the FITS files (spec 019). */
export function composeGrading(db: Database.Database) {
  return makeFrameGrading(gradingDeps(db))
}

/** Where a night went, over the same lights and limits (spec 049). */
export function composeNightReports(db: Database.Database) {
  return makeNightReports(gradingDeps(db))
}

/**
 * Composition root for the hexagonal core inside the desktop app. IPC handlers call these use
 * cases instead of services as each service is strangled out of src/main/services.
 */
/** Experiments over one stack: kept in SQLite, run as post-process jobs, read back through the image pixels. */
function composeExperiments(db: Database.Database, deps: Pick<ExperimentDeps, 'plan' | 'tools' | 'probe' | 'jobs'>) {
  const folder = new NodeOutputFolder()
  const all: ExperimentDeps = {
    ...deps,
    store: new SqliteExperimentStore(db),
    folder,
    hasher: new NodeContentHasher(),
    space: new NodeSirilWorkspace(db),
    pixels: imagePixels,
    clock: systemClock
  }
  const targetName = async (id: string) => (await new SqliteStackCatalogue(db).describeTarget(id))?.name ?? null
  return {
    create: makeCreateExperiment(all),
    list: makeListExperiments(all),
    describe: makeDescribeExperiment(all),
    run: makeRunExperiment(all),
    compare: makeCompareExperiment(all),
    prefer: makePreferVariant(all),
    exportReport: makeExportExperimentReport({ ...all, targetName })
  }
}

export function composeCore(db: Database.Database) {
  const frames = new SqliteFrameCatalogue(db)
  const dismissals = new SqliteDismissalStore(db)
  const hashes = new SqliteFileHashStore(db, systemClock)
  const archives = new SqliteArchiveStore(db)
  const listStackingSuggestions = makeListStackingSuggestions({ frames, dismissals, archives })
  const setting = settingReader(db)
  const tools = new NodeToolHub({
    setting,
    registry: appPaths
  })
  const probe = new NodeToolProbe()
  const stacks = new SqliteStackCatalogue(db)
  const jobStore = new SqliteJobStore(db)
  const grading = composeGrading(db)
  const estimateSirilRun = makeEstimateSirilRun({ workspace: new NodeSirilWorkspace(db), selection: grading, memory: new NodeMemoryProbe() })
  const planPostProcessing = makePlanPostProcessing({ stacks, tools, workspace: new NodeSirilWorkspace(db) })
  const planSyqon = makePlanSyqon({ stacks, tools, workspace: new NodeSirilWorkspace(db), models: makeListSyqonModels({ tools, probe, cache: syqonModels }) })
  const planningSettings = new SqlitePlanningSettings(db)
  const ephemeris = new AstronomyEngineEphemeris()
  const positions = new SqliteTargetPositions(db)
  const planForward = makePlanForward({
    frames,
    positions,
    settings: planningSettings,
    ephemeris,
    clock: systemClock
  })
  const solves = new SqliteSolveStore(db)
  const mosaics = new SqliteMosaicStore(db, systemClock)
  const sky = { store: solves, mosaics, settings: planningSettings, ephemeris, clock: systemClock }
  const clearSkies = makeClearSkies({
    planning: planningSettings,
    weather: new SqliteWeatherSettings(db),
    ephemeris,
    clock: systemClock,
    publicSource: provider => weatherCache(publicWeatherSource(provider)),
    serviceSource: address => weatherCache(new WeatherServiceSource(address))
  })
  const folders = composeFolders(db)
  const queueStack = makeQueueStack({ estimate: estimateSirilRun, tools, stacks, store: jobStore, clock: systemClock })
  const planMosaic = makePlanMosaic(sky)
  const comets = new SqliteCometStore(db, systemClock)
  const workspaces = composeWorkspaces(db, { planMosaic, settings: planningSettings, ephemeris, solves, mosaics, selection: grading, hashes })
  const describeJoins = makeDescribeJoins({ captures: workspaces.captures, solves, tools, jobs: jobStore, workspace: new NodeSirilWorkspace(db), area: new NodeJoinArea(), folder: w => folders.mosaicDir(w) })
  const library = { store: new SqliteLibraryLayoutStore(db), folders: new NodeLibraryFolders(isAstronomicalName) }
  return {
    /** Which folder holds each part of the library, with a suggestion (specs/044-library-layout). */
    describeLibraryLayout: makeDescribeLibraryLayout(library),
    /** The site set from Home, latitude and longitude together (specs/046-everyday-ux). */
    saveSite: makeSaveSite({ writer: planningSettings }),
    chooseLibraryLayout: makeChooseLibraryLayout(library),
    listStackingSuggestions,
    listNextActions: makeListNextActions({
      listStackingSuggestions,
      planForward,
      listMosaicGaps: makeListMosaicGaps(sky),
      listMessierGaps: () => composeMessier(db).gapsTonight(MESSIER_GAPS_IN_NEXT_ACTIONS),
      onPlanError: error => console.error('Forward planning failed; showing stacking suggestions only', error),
      onMessierError: error => console.error('Messier gaps failed; leaving them out of Next actions', error)
    }),
    dismissSuggestion: makeDismissSuggestion({ frames, dismissals, clock: systemClock }),
    discoverTargets: makeDiscoverTargets({ frames }),
    discoverTarget: makeDiscoverTarget({ frames }),
    reportHiddenData: makeReportHiddenData({ frames, hashes }),
    findDuplicates: makeFindDuplicates({ files: new SqliteFileIndex(db), hasher: new NodeContentHasher(), hashes }),
    prepareSirilWorkspace: makePrepareSirilWorkspace({ workspace: new NodeSirilWorkspace(db), selection: grading }),
    grading,
    /** Leaves one night of a stack's source folder out, or uses it again (ADV-008). */
    leaveOutNight: async (sourceDir: string, night: string, leftOut: boolean) =>
      grading.setNightLeftOut(await sourceLightPaths(new NodeSirilWorkspace(db), sourceDir), night, leftOut),
    estimateSirilRun,
    planForward,
    /** Which targets clear the user's horizon on a night, and when (specs/050-measured-skyline). */
    listUpTonight: makeListUpTonight({ positions, settings: planningSettings, ephemeris, clock: systemClock }),
    /** The lowest altitude and skyline every plan keeps to. */
    horizon: makeHorizon({ settings: planningSettings }),
    /** The next three nights' skies on Home (specs/036-clear-skies). */
    clearSkies,
    /** Tonight's sky at a glance on Home (specs/043-sky-insight), over the same kept forecast. */
    describeSkyInsight: makeDescribeSkyInsight({
      planning: planningSettings,
      quality: new SqliteSkyQualitySettings(db),
      ephemeris,
      clock: systemClock,
      clearSkies
    }),
    /** The same outlook with every source asked now, for Settings → Weather's check (WX-009). */
    checkWeather: makeClearSkies({
      planning: planningSettings,
      weather: new SqliteWeatherSettings(db),
      ephemeris,
      clock: systemClock,
      publicSource: provider => publicWeatherSource(provider),
      serviceSource: address => new WeatherServiceSource(address)
    }),
    listTools: makeListTools({ tools }),
    /** Runs each tool's version flag and SyQon's model list (NFR-017). */
    checkToolHealth: makeCheckToolHealth({ tools, probe, cache: syqonModels }),
    planPostProcessing,
    planSyqon,
    windows: tools.windows,
    targetName: async (id: string) => (await stacks.describeTarget(id))?.name ?? null,
    queueStack,
    /**
     * The overnight batch (specs/048-overnight-batch): every target ready to stack, picked and queued
     * together. `places` gives a target's raw and Siril work folders, as its own page has them.
     */
    overnight: (places: StackPlaces) =>
      makeOvernightBatch({
        suggestions: listStackingSuggestions,
        frames,
        estimate: estimateSirilRun,
        queueStack,
        places,
        workspace: new NodeSirilWorkspace(db),
        workArea: () => folders.workArea(),
        store: jobStore,
        settings: new SqliteJobSettings(db),
        clock: systemClock,
        oneAtATime: batchQueueing
      }),
    queuePostProcess: makeQueuePostProcess({ plan: planPostProcessing, tools, store: jobStore, clock: systemClock }),
    /**
     * The experiment lab (specs/040-experiment-lab): variants of one stack, run by the job runner.
     * `context` gives a target's Siril work folder and the read-only folders, as the post-processing card has them.
     */
    experiments: (context: (targetId: string) => Pick<PostProcessingOptions, 'workDir' | 'readOnlyDirs'>) =>
      composeExperiments(db, { plan: (id, options) => planPostProcessing(id, { ...context(id), ...options }), tools, probe, jobs: jobStore }),
    archive: makeArchiveTarget({
      holds: targetHolds,
      area: new NodeArchiveArea(),
      store: archives,
      frames,
      stacks,
      jobs: jobStore,
      workspace: new NodeSirilWorkspace(db),
      clock: systemClock
    }),
    queueSyqon: makeQueueSyqon({ plan: planSyqon, store: jobStore, clock: systemClock }),
    queueSolves: makeQueueSolves({
      store: solves,
      mosaics,
      preferred: makePreferredSolver({ tools, solvers: plateSolvers() }),
      jobs: jobStore,
      clock: systemClock,
      workDir: id => folders.solveWorkDir(id)
    }),
    /** Joining a mosaic's masters into one picture with Siril (specs/051-mosaic-join). */
    describeJoins,
    queueJoin: makeQueueJoin({ describe: describeJoins, tools, store: jobStore, clock: systemClock }),
    describeTargetGeometry: makeDescribeTargetGeometry({ store: solves, mosaics }),
    planMosaic,
    saveMosaicPlan: makeSaveMosaicPlan({ store: solves, mosaics, clock: systemClock }),
    exportMosaicCsv: makeExportMosaicCsv(planMosaic),
    /** Mosaic workspaces: versioned grids on the sky (specs/037-mosaic-workspace). */
    workspaces,
    /** Astronomy projects judged from the index each time (specs/038-astronomy-projects). */
    projects: composeProjects(db, { frames, grading, workspaces: new SqliteMosaicWorkspaceStore(db), coverage: workspaces.coverage }),
    /** What another hour buys, per target, filter and panel (specs/039-integration-forecasts). */
    integration: {
      target: makeDescribeIntegration({ grading, goals: new SqliteIntegrationGoalSource(db) }),
      mosaic: makeDescribeMosaicIntegration({ coverage: workspaces.coverage })
    },
    /** A target in numbers: distance, light-travel time, true size (specs/042-learning). */
    objectNumbers: makeDescribeObjectNumbers({ targets: new SqliteTargetFacts(db), clock: systemClock }),
    setCometOrbit: makeSetCometOrbit({ comets }),
    planComet: makePlanComet({ comets, workspace: new NodeSirilWorkspace(db), selection: grading, ephemeris, settings: planningSettings, targets: stacks })
  }
}

/** The astronomy projects' use cases over SQLite (specs/038-astronomy-projects). */
function composeProjects(db: Database.Database, deps: { frames: SqliteFrameCatalogue; grading: FrameGrading; workspaces: SqliteMosaicWorkspaceStore; coverage: DescribeCoverage }) {
  const all = { ...deps, store: new SqliteProjectStore(db), sources: new SqliteProjectSources(db), clock: systemClock }
  return {
    list: makeListProjects(all),
    sources: makeListProjectSources(all),
    create: makeCreateProject(all),
    describe: makeDescribeProject(all),
    addTargets: makeAddProjectTargets(all),
    removeTarget: makeRemoveProjectTarget(all),
    setRule: makeSetCompletionRule(all),
    update: makeUpdateProject(all),
    addNewMembers: makeAddNewSourceMembers(all),
    exportManifest: makeExportProjectManifest(all)
  }
}

/** The mosaic workspace's use cases over SQLite (specs/037-mosaic-workspace). */
function composeWorkspaces(
  db: Database.Database,
  deps: {
    planMosaic: PlanMosaicForTarget
    settings: SqlitePlanningSettings
    ephemeris: AstronomyEngineEphemeris
    solves: SqliteSolveStore
    mosaics: SqliteMosaicStore
    selection: FrameSelection
    hashes: SqliteFileHashStore
  }
) {
  const store = new SqliteMosaicWorkspaceStore(db)
  const base = { store, clock: systemClock }
  const placing = { workspaces: store, assignments: new SqliteMosaicAssignmentStore(db), solves: deps.solves, mosaics: deps.mosaics }
  const covering = { ...placing, selection: deps.selection, hashes: deps.hashes, goals: new SqliteIntegrationGoalSource(db) }
  return {
    list: makeListWorkspaces(base),
    create: makeCreateWorkspace(base),
    saveRevision: makeSaveWorkspaceRevision(base),
    describe: makeDescribeWorkspace({ ...base, settings: deps.settings, ephemeris: deps.ephemeris }),
    exportPlan: makeExportWorkspace(base),
    fromTarget: makeWorkspaceFromTarget({ ...base, planMosaic: deps.planMosaic }),
    archive: makeArchiveWorkspace(base),
    fromSolve: makeGridFromSolvedFile({ store: deps.solves }),
    preview: editGrid,
    /** Where each solved capture lands on a revision's panels (MO-004 to MO-006, MO-013). */
    captures: makePlaceCaptures(placing),
    assign: makeAssignCapture({ ...placing, clock: systemClock }),
    previewChanges: makePreviewRevisionChanges(placing),
    /** Coverage, depth per filter against the goals, gaps and the next session (MO-008, MO-011). */
    coverage: makeDescribeCoverage(covering),
    exportNext: makeExportNextSession(covering),
    /** A centre typed as text, read in the core (MO-014). */
    parseCentre: (ra: string, dec: string) => ({ raDeg: parseRa(ra), decDeg: parseDec(dec) })
  }
}

export interface JobsHostOptions {
  /** Folder for job logs. */
  logsDir: string
  /** Seconds since the last keyboard or mouse input (Electron's powerMonitor). */
  userIdleSeconds: () => number | null
  /** False where the run window must never start a job (the headless server, PI-013). */
  windowJobs?: false
  onChange: () => void
}

/** The job runner: one per app, since it holds the running process. */
export function composeJobs(db: Database.Database, options: JobsHostOptions): JobScheduler {
  const workspace = new NodeSirilWorkspace(db)
  return makeJobScheduler({
    store: new SqliteJobStore(db),
    settings: new SqliteJobSettings(db),
    machine: new NodeMachineMonitor({ userIdleSeconds: options.userIdleSeconds, windowJobs: options.windowJobs }),
    runner: new NodeProcessRunner(),
    logs: new FileJobLogs(options.logsDir),
    workspace,
    prepare: makePrepareSirilWorkspace({ workspace, selection: composeGrading(db) }),
    runArea: new NodeRunArea(),
    targetName: async id => (await new SqliteStackCatalogue(db).describeTarget(id))?.name ?? null,
    readOnlyDirs: () => composeFolders(db).readOnlyDirs(),
    clock: systemClock,
    solve: makeRunSolveJob({ solvers: plateSolvers(), store: new SqliteSolveStore(db), clock: systemClock }),
    join: makeRunJoinJob({ area: new NodeJoinArea(), clock: systemClock }),
    onChange: options.onChange,
    holds: targetHolds
  })
}

/**
 * The Vespera ingest (spec 034) on the scope at `host`: scan, name, plan and copy, over the FTP
 * connection of spec 033. Transfers are indexed at the top of the folder copies land in.
 */
export function composeVesperaIngest(host: string, port: number, landingRoot: string | null) {
  const scope = new FtpVesperaScope(new NodeScopeFiles(), host, port)
  const disk = new NodeIngestDisk()
  const store = new FileVesperaTransferStore(landingRoot === null ? null : path.join(landingRoot, TRANSFER_INDEX_FILE))
  return {
    store,
    disk,
    scan: makeScanVespera({ scope, clock: systemClock }),
    identify: makeIdentifyTarget({ scope, metadata: new NodeVesperaMetadata() }),
    plan: makePlanVesperaTransfer({ disk, store, clock: systemClock }),
    run: makeRunVesperaTransfer({ scope, disk, hasher: new NodeContentHasher(), store, clock: systemClock })
  }
}

export type VesperaIngest = ReturnType<typeof composeVesperaIngest>

/**
 * The Vespera page's one copy queue (spec 034, VIN-031). It outlives a change of settings, as it
 * holds the copy under way, so `run` is asked for the transfer runner of the settings in force.
 */
export function composeVesperaCopyQueue(run: () => VesperaIngest['run'], onFinished: () => Promise<void> | void) {
  return makeVesperaCopyQueue({ run: (job, options) => run()(job, options), clock: systemClock, onFinished })
}

export type Core = ReturnType<typeof composeCore>

/** Shrinks gallery pictures before they go to the window (NFR-021); the app sets Electron's decoder at start. */
let pictureShrinker: PictureShrinker | null = null

/** The gallery last composed, kept so a thumbnail is checked against the last listing without walking the folder again. */
let pictureGallery: { db: Database.Database; shrinker: PictureShrinker | null; pixels: NodeImagePixels; gallery: PictureGallery } | null = null

/** Shrinks gallery pictures with this from now on. The app calls this at start; tests send pictures whole. */
export function shrinkPicturesWith(shrink: PictureShrinker): void {
  pictureShrinker = shrink
}

/** The gallery of finished pictures (spec 031), one per database handle, shrinker and pixel reader. */
export function composePictureGallery(db: Database.Database): PictureGallery {
  if (pictureGallery?.db !== db || pictureGallery.shrinker !== pictureShrinker || pictureGallery.pixels !== imagePixels) {
    const pixels = imagePixels
    const made = makePictureGallery({
      folder: new NodePictureFolder(settingReader(db), pictureShrinker),
      catalogue: new SqliteObjectCatalogue(db),
      planning: new SqlitePlanningSettings(db),
      // A TIFF's kind is judged on the inspect worker and kept in the index (GAL-015).
      tones: new SqlitePictureTones(db, path => pixels.tones(path), systemClock)
    })
    pictureGallery = { db, shrinker: pictureShrinker, pixels, gallery: made }
  }
  return pictureGallery.gallery
}

/** The companion screens last composed; one per database, so a waiting pairing outlives a request. */
let companion: { db: Database.Database; companion: Companion } | null = null

const placeRoute = (id: string) => {
  const item = NAV_ITEMS.find(i => i.id === id)
  if (!item) throw new Error(`The map of places has no "${id}".`)
  return item.to
}

/** Pairing and steering companion screens (specs/035-pi-variant, PI-017 to PI-023). */
export function composeCompanion(db: Database.Database): Companion {
  if (companion?.db !== db) {
    const places = { home: placeRoute('home'), sky: placeRoute('sky'), jobs: placeRoute('jobs'), images: placeRoute('images'), messier: placeRoute('messier') }
    companion = { db, companion: makeCompanion({ devices: new SqliteCompanionStore(db), secrets: nodeCompanionSecrets, clock: systemClock, places }) }
  }
  return companion.companion
}
