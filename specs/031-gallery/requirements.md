# 031 Gallery: requirements

This is slice H2, the second half of the gallery (see the roadmap). Leigh asked (2026-10-14) for
"a general Gallery capability which shows the PNG images from the root in a traditional Gallery
capability. Each image should have a side bar with details of it abstracted from the image name
e.g. M31.png should pull information on what the M31 is and give links to other parts of the
system if we wanted to go exploring the data."

H1 (spec 025) looks at one target's masters and finished images from its page. H2 is the other
way in: every finished picture at once, as a gallery, each one leading back to its target.

## What this slice delivers

- **Gallery** replaces the Images page (the sidebar's Files → Gallery). It shows every PNG and
  JPEG in the images folder of the home folder and the folders inside it as a grid of thumbnails,
  newest first, captioned with the object each shows. A search box and a sort (newest, name,
  object) narrow it down.
- **Viewer and side panel.** Picking a picture shows it larger beside a side panel; the arrow keys
  move through the pictures. The panel says, for each object the picture's name names:
  - what it is: a sentence ("A galaxy in Andromeda, magnitude 3.4, 3°, about 6 full moons
    across."), its type, constellation, magnitude, size, coordinates and other names;
  - when it is best placed: the month it is highest at midnight, how high it climbs from the
    user's site, and whether a dual-band or narrowband filter suits it;
  - what the user has of it: light frames, integration, nights, the last night, masters and its
    workflow stage;
  - links to explore: its target page (overview, files and compare, stack and process, notes and
    nights), its mosaic plan in the Sky planner, its collections, the picture's folder, and its
    SIMBAD and Wikipedia pages.

## Changes to the blueprint

- **The root is the images folder of the home folder.** The home scan already treats
  `<home>/images` as the place for finished pictures, and the old Images page read it; the gallery
  reads the same folder and every folder inside it, leaving out hidden folders and links so a loop
  or a link out of the folder is never followed. Browsing the NAS beyond that waits for #38.
- **PNG and JPEG only.** The window can draw both; TIFF needs a decoder the app does not have (as
  in spec 025), so TIFF exports are left out rather than shown as empty tiles. *Changed by the
  follow-up below: TIFFs are shown, from the TIF folder too.*
- **The name is read, the pixels are not.** The objects come from the file's name, else the
  nearest folder that names one, matched against the app's own catalogues (Messier, NGC, IC,
  Caldwell, Sharpless and the targets' aliases). A plate-solved picture's field is spec 025's
  overlay; the gallery does not solve.
- **What an object is comes from the app's catalogue, with two pages to read more.** The seeded
  catalogues hold type, constellation, magnitude, size and position but no prose, so the panel
  writes one sentence from those and offers the object's SIMBAD and Wikipedia pages. The app
  builds those two addresses from the catalogue and opens them in the browser; the window cannot
  name any other address.
- **The image-by-object lookup is shared.** `readImageName` and `objectNameIndex` in
  `packages/domain/src/object-names.ts` and the `ObjectCatalogue` port are what any other slice
  that needs a picture's object (the Messier poster, J) should use.

## Follow-up: TIFF stacks from the TIF folder (GAL-014)

Leigh (2026-12-08): "TIF folder contains images that we could use in the gallery but it is not
picked up right now". His `TIF` folder holds 35 stacks named for their objects (`M31.tif`,
`IC434 5 Hour.tif`), 63 to 161 MB each: uncompressed 16-bit RGB TIFFs written by the Seestar app.
The gallery read only `<home>/images`, and only PNG and JPEG.

- **Two roots.** The gallery shows the library's pictures folder and then its TIFF folder, whichever
  it has: the ones chosen in Settings (spec 044, LAY-004), else `images` and `TIF` in the home
  folder found in any letter case. One folder chosen for both is read once. TIFFs in
  the images folder are shown too. The `PictureFolder` port's `root()` became `roots()`.
- **The app reads TIFF now.** `src/main/fits/tiff-reader.ts` reads uncompressed stripped TIFFs of 8
  or 16-bit integers or 32-bit floats, interleaved or planar, either byte order. For a thumbnail it
  keeps every nth row and column and reads only the rows it keeps, so a 75 MB stack costs a few
  megabytes of reads (about 20 ms a file on Leigh's drive). Compressed or tiled TIFFs are refused
  with a reason (GAL-013).
- **Stretched only when linear.** Windows' own thumbnailer draws these stacks almost black: Seestar
  saves them unstretched, 99% of every channel below 6.4% of the range. A finished picture spreads
  its subject over the midtones (Leigh's two PNGs: 43% and 63%). So a TIFF is auto-stretched with the
  inspector's rule when 99% of every channel lies under a tenth of the range (`looksLinear`,
  `LINEAR_P99`), and drawn with its own tones otherwise.
- **On the worker.** TIFFs are read and stretched on the inspect worker (NFR-019) and encoded as
  JPEG by the desktop app; the preview is at most 1,024 pixels wide (`PREVIEW_MAX_WIDTH`), so the
  large view of a TIFF is that size. Without the desktop app (the headless server) a TIFF says it is
  drawn by the desktop app only.

## Follow-up: what each picture is (GAL-015)

Leigh (2026-12-08): "lets have a classification for TIFs so as its easier to do image
manipulation". He chose a class by processing state, with a badge and a filter.

- **Three kinds, work still to do first.** A *linear stack* is a TIFF still unstretched (as the
  Seestar or a stacker saves it): it needs processing. A *processed TIFF* has been stretched but is
  kept at full depth for more work. A *finished picture* is a PNG or JPEG. The rule is GAL-014's
  `looksLinear`, judged on the same sampled rows as the thumbnail (`imageLooksLinear`,
  `packages/domain/src/picture-kind.ts`), so a tile's badge and its look agree.
- **Judged once, kept until the file changes.** The first time the gallery lists a TIFF it reads it
  on the inspect worker (about 50 ms on Leigh's drive) and keeps the answer in `picture_tones`
  (`PictureTones` port, `SqlitePictureTones`) with the file's size and modified time; a later visit
  reads nothing unless either changed. A TIFF that cannot be read has no kind and is not read again
  until it changes.
- **Badge and filter.** Each tile and the side panel carry the kind as a badge; tabs above the grid
  (All, Linear stacks, Processed TIFFs, Finished pictures, each with its count) show one kind. A
  kind with no pictures is not offered, and the tabs are hidden when there is only one kind.

## Gallery

| ID | Pattern | Requirement |
|----|---------|-------------|
| GAL-001 | Event | When the user opens the gallery, the system shall show every PNG, JPEG and TIFF file in the images and TIF folders of the home folder and in the folders inside them, to eight folders deep and leaving out hidden folders and links, as a grid of thumbnails, newest first, each captioned with the objects its name names or else its file name, and let the user search by file or object name and sort by date, name or object. |
| GAL-002 | Event | When the user picks a picture, the system shall show it larger beside a side panel with its file name, folder, size and date, and move to the previous or next picture with the arrow keys or buttons. |
| GAL-003 | Ubiquitous | The system shall read the objects a picture shows from its file name, else from the nearest folder it is in that names one, recognising Messier, NGC, IC, Caldwell and Sharpless designations in any letter case, with or without a space, underscore, hyphen or leading zeros (M31, m_031, Messier 31, NGC7000, Sh2-155), and the catalogue's common names and aliases as whole words, written with spaces, separators or in camel case (Andromeda Galaxy, AndromedaGalaxy), naming each object once. |
| GAL-004 | Unwanted | If a number in a name has no catalogue prefix, is beyond the last object of its catalogue, or a common name is shorter than four letters or part of a longer word, then the system shall not count it as an object. |

## Side panel

| ID | Pattern | Requirement |
|----|---------|-------------|
| GAL-005 | Event | When the user picks a picture whose name names a catalogue object, the system shall show for each object its name and designations, one sentence on what it is, where it is, how bright and how large, and its type, constellation, magnitude, size, right ascension, declination and other names. |
| GAL-006 | Event | When the user picks a picture whose name names a catalogue object, the system shall show what the user has of it: light frames, integration, nights with frames, the last of them, stacked masters and its workflow stage. |
| GAL-007 | Event | When the user picks a picture whose name names a catalogue object, the system shall show the month it is highest at midnight, how high it climbs from the user's site or that it never rises there (or, without a site, a link to set one), and whether a dual-band or narrowband filter suits it. |
| GAL-008 | Event | When the user picks a picture whose name names a catalogue object, the system shall link to its target page's overview, files, stack and process, and notes and nights, its mosaic plan in the Sky planner, its collections and the picture's folder, and open its SIMBAD or Wikipedia page in the browser from an address the app builds from the catalogue. |
| GAL-009 | Unwanted | If neither a picture's name nor its folders name a catalogue object, then the side panel shall say so and how to name the file so it is recognised. |
| GAL-010 | Unwanted | If a picture's name holds a designation the app's catalogues do not hold, then the side panel shall say that designation is not in the catalogue. |
| GAL-011 | Unwanted | If the window asks for a picture that is not in the gallery's last listing, that was listed under a home folder or gallery folders since changed, or that is no longer a plain file inside the images or TIF folder (a gallery folder or picture that is a link), then the system shall refuse it without reading it or walking the folders again. |
| GAL-012 | State | While no home folder is set or it has neither an images nor a TIF folder, the gallery shall say so and link to Settings → Folders. |
| GAL-013 | Unwanted | If a picture cannot be read, then the system shall show why in its place. |
| GAL-014 | Event | When the gallery shows a TIFF, the system shall read it at the size shown, reading only the rows it keeps, and shall auto-stretch it with the inspector's stretch when 99% of every channel lies under a tenth of its range, else show it with its own tones. |
| GAL-015 | Event | When the gallery lists its pictures, the system shall class each TIFF as a linear stack when it looks linear by GAL-014's rule and as a processed TIFF otherwise, and each PNG or JPEG as a finished picture, show the class on its tile and side panel, and let the user show one class at a time with its count; it shall read a TIFF's pixels for this only when its size or modified time differs from when it was last classed, and give a TIFF it cannot read no class. |

## Quality

| ID | Pattern | Requirement |
|----|---------|-------------|
| NFR-021 | Ubiquitous | The system shall send the window thumbnails at most 400 pixels wide and the larger view at most 2048 pixels wide, shrunk in the main process when the picture can be decoded, shall not send or decode in the main process a file over 50 MB that the system's thumbnailer could not shrink, shall keep at most 64 MB of shrunk pictures in memory, and shall never write, rename or move a file in the images or TIF folder. |
