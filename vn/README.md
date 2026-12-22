# Visual novel reader

The visual novel library opens at the site root. Serve this repository over HTTP
so the browser can fetch local scripts.

```sh
python3 -m http.server 8000
# http://localhost:8000/
```

The same files work under a project path such as `/arknights/`. No build step
or server rewrites are required for reading.

The header uses the **Amiya & pages** logo (option 08).
Its standalone SVG and the saved alternatives—01, 02, 03, 04, 10, 11, 12, 14,
and 15—are in [the logo gallery](design/logo-options/README.md).

## Library and playable stories

The library currently offers 153 bilingual scenes across seven main chapters
(including the prologue), one side story collection and two vignettes. Search
collections by name or chapter number. Collection pages show stories in game
order, read status and progress. **Awaiting review** marks new translations
until their first review. Corrections preserve the scene's review status.
Changing the display language keeps the same set of published stories.

The maintained inventory covers six categories. The following views become
available when they have published stories.

Operator Records and Operator Modules first list operators, each with a portrait
and combined completion count. Selecting an operator lists all their records or
modules directly, with individual module artwork and read/unread controls.
Search in these sections matches operator names and record/module titles.
The operator index uses game character IDs; alternate forms with distinct
operator IDs remain separate, while Amiya's class-specific modules share her page.
Existing collection/story links and independent progress remain unchanged.
Integrated Strategies shows one card per topic, ordered from Ceobe's Fungimist
onward. Each topic lists its entry/endings and monthly squad stories under
separate headings, with combined reading progress. Search matches
topic, squad, and story titles. The existing entry/endings URL opens the combined
topic page; squad and story URLs still work, and each original collection keeps
its own progress. Breadcrumbs and return links lead back to the topic.
Collection cards, Continue reading, collection headings, and story opening
screens use collection artwork. Square frames preserve the image's proportions
and normally show it in full. Phantom, Mizuki, Expeditioner, and Sarkaz IS covers
use individual square crops to reduce excess transparent margins while keeping
their titles and main artwork visible; monthly squads inherit the same framing.
Chapters use episode covers, events use
archive covers, operator records use portraits, modules use their equipment art
(or an operator portrait when that icon is missing), and Integrated Strategies
uses topic artwork shared with its monthly squads. Images load lazily in grids
and retry a raw GitHub mirror if the CDN fails; a neutral placeholder preserves
navigation when a cover is missing or both mirrors fail.
Cover images decode and receive their crop before being revealed. A shared cache
keeps up to 24 decoded covers and remembers successful mirrors. Library language,
filter and progress updates reuse ready artwork that remains in the view; stories
in the same collection also reuse their opening cover. Repeated artwork has an
independent frame and crop at each placement. Late decoding cannot update a
removed frame, and slow first loads leave the square placeholder stable.

All 998 inventory collections have mapped artwork. All 18 chapters, event archive
cards, and IS topics 1–5 (including their monthly squads) use the pinned English
ArknightsAssets2 snapshot. The chapter artwork uses the newer, wider layered
cards, shown in full inside square frames. Migrating 59 covers from the retired
ArknightsAssets repository updated 91 collections, including inherited squad
covers. English release artwork replaces most Chinese title lettering; this is
not a general resolution upgrade.

Delicious On Terra, A Flurry to the Flame, It's Been A While, and Ceobe's Fungimist
use custom AI-generated covers with English titles and transparent backgrounds.
They use event banners and official category artwork as references; they are not
official covers. The images, prompts, source references and checksums are in
`assets/covers/generated/`. The original event banners from Arknights Terra Wiki
and PRTS remain preserved without modification in `assets/covers/`, with their
provenance in `assets/covers/sources.json`. VN collection covers no longer depend
on the retired ArknightsAssets repository.
Some images still contain Chinese text baked into the artwork, even in the
English snapshot; changing the reader language does not translate it. The
placeholder remains a fallback for loading failures and future unmapped entries.

All **153 scenes** have been reviewed and are available in Spanish and English.

| Collection | Playable / translated scenes |
| --- | --- |
| Chapter 00 | 14 / 14 |
| Chapter 01 | 12 / 12 |
| Chapter 02 | 20 / 20 |
| Chapter 03 | 16 / 16 |
| Chapter 04 | 20 / 20 |
| Chapter 05 | 17 / 17 |
| Chapter 06 | 27 / 27 |
| Children of Ursus | 7 / 7 |
| Operational Intelligence | 7 / 7 |
| Darknights Memoir | 13 / 13 |

Darknights Memoir includes DM-1 through DM-8 and DM-ST-1; DM-4 has no story.
The choices in DM-7 before combat belong to Scout. Their visible label remains
anonymous (Interlocutor / Speaker), while review notes identify Scout and retain
the original choice values and physical source lines.

Both 6-2 scenes play in VN. The before-operation script has a single Doctor
option with three values at line 198. VN uses only values paired with visible
options. Unused values do not create branches or
valid saved answers. Both language scripts retain the original structure.
Language alignment also checks the visible option count.

The 6-8 source also uses `[Dialog ]` and `[daley(time=1)]`; VN accepts the whitespace and recognizes
`daley` as the source spelling of `delay`. Both AVG files remain unchanged, and
physical line references are preserved.

## Entry points and bookmarks

`index.html` at the root loads `./vn/app.mjs`, `./vn/reader.css` and
`./favicon.ico`. The only job of `vn/index.html` is to replace the current
location with the parent directory while retaining the query and fragment.
Browser Back skips this redirect. Links on a different host still need a
redirect on that host if the project ever moves.

The catalog uses paths relative to the deployed `vn/` directory.
`vn/paths.mjs` resolves them from the module URL, including local covers,
the three JSON files in `vn/data/`, English in `./sources/en/` and Spanish
in `../gamedata/es_ES/story/`. A new review stores the same absolute English
URL that the loader requested. Existing notes retain their historical URLs.

| Old request | Destination |
| --- | --- |
| `/vn/?from=old#/main/chapter-0/prologue-1` | `/?from=old#/main/chapter-0/prologue-1` |
| `/arknights/vn/index.html#/vignettes/children-of-ursus/habits` | `/arknights/#/vignettes/children-of-ursus/habits` |
| `/#main&main_6&20` | `/#/main/chapter-6/6-14-after` |
| `/#main&main_6&21` | `/#/main/chapter-6/6-13-no-light-without-fire` |
| `/#main&main_7&0` | Local unpublished-story message and a library link |

The reader looks up classic bookmarks in `data/legacy-routes.json` on demand.
Published links use replacement history with their canonical hash. Unknown or
malformed links show a local missing-page message. Neither case requires a
remote text lookup. On regular VN links, removing the story slug opens its
collection and removing the collection slug opens its category. The selector
and previous/next links follow published game order. Each ending links back
to its collection, operator or topic.

The home page's **Continue reading** section shows only the most recently active
chapter or collection in each category, ordered by recency. The home card,
category card, and collection/operator/topic page use the same continuation
target. An unfinished reading resumes at its saved position. Completing or
marking a story read points to the next unread published story in that
collection. Finishing the last story removes these links
without jumping to another chapter or reviving an older bookmark on the home
page. Marking unread clears the position; starting a new reading restores its
resume link. Earlier bookmarks remain available on their collection pages.

## Playback and progress

- Spanish is the default. Language switches retain the line and selected branch.
  Spanish scripts are read directly from `../gamedata/es_ES/`; translations are
  neither copied nor regenerated. Story and collection names retain their
  upstream titles. Settings can change the Doctor's name.
- Stage artwork, character focus, backgrounds/CGs, crossfades, image transforms,
  cut-ins, item overlays, blockers, grayscale, camera shake, and waits use the script's events. Next can
  skip a transition. Space/Right advance, Left goes back, and H opens history.
  Space takes priority over focused buttons, links, and selectors while reading,
  including after closing a dialog; on a loaded story cover it begins reading.
  Enter activates focused controls and choices. Open dialogs and text fields
  keep normal keyboard behavior, and holding Space does not repeatedly advance.
- Character sprites stay mounted when only focus changes. New expressions load
  and decode offscreen before replacing the previous face. The current line and
  next two reachable lines warm a cache of at most 12 sprites; data-saving mode
  disables this lookahead. Departing operators still disappear immediately, and
  Back, history and navigation invalidate outdated image swaps. Cold or slow
  downloads can delay a new expression, but do not blank the existing operator.
- History opens at the latest entry. Its title and close button stay visible
  while the entries scroll, including on mobile and in fullscreen.
  Named dialogue shows the focused character's portrait and expression using
  arkdata thumbnails. Narration, choices and lines without a focused
  character remain text-only. Recent portraits preload while reading; older ones
  load near the history viewport. A bounded cache shares decoded thumbnails and
  remembers the working mirror. Reopening history or switching languages reuses
  existing rows and images. Portraits appear only after decoding, with the
  speaker's initial as a stable fallback while loading or if both mirrors fail.
  Loading never shifts entries or blocks closing history; leaving the story
  cancels pending portrait updates. Data-saving mode disables preloading.
- Typewriter speed, automatic reading, choices, history, restart, reduced motion,
  and mobile layout are supported. Sound and settings are global header controls,
  available from the library and every story. A volume slider beside the sound icon
  adjusts music and effects from 0–100%, including during fades. Volume defaults to
  55% (the previous playback level); mute remains a separate toggle, so adjusting
  the slider while muted stays silent. Sound defaults to muted; sound, volume,
  text speed, Doctor's name, and reduced motion persist across stories and reloads.
  Arrow keys adjust the focused slider; Space still advances the story.
  Covers and the library stay silent. Hiding the tab stops automatic reading and
  suspends sound; returning restores sound when enabled.
- Back and history preserve the current music's playback position when the
  destination uses the same track. A different track starts from the beginning,
  and a silent scene stops the music. Language changes also preserve the track.
- The speed selector beside Auto offers 0.5×, 1×, 1.5×, 2× and 3×. It scales the
  text-length-based pause after each line finishes typing; 1× preserves the original
  timing. Changing it during Auto starts a fresh pause at the selected speed without
  replaying the scene. The speed is global and persists across stories and reloads.
  Text typing, scripted animations and audio retain their existing speeds. Choices,
  dialogs, the ending and hiding the tab still stop Auto; changing speed does not
  turn Auto on. Space still advances when the speed selector has focus.
- The fullscreen button beside Next expands the story while keeping sound, settings,
  history and translation review available. Click it again or press Esc to exit;
  Enter activates the focused button, while Space still advances. Artwork keeps
  its 16:9 scene proportions with letterboxing, and long dialogue can scroll.
  Browsers that cannot enter native fullscreen use a full-window view with browser
  chrome still visible. Fullscreen leaves progress and preferences unchanged and
  exits on navigation or reload; it is not a saved preference.
- Progress is independent **per main-story chapter**, **per side story/vignette
  collection**, and **per operator-record/module/Integrated Strategies
  collection**. Each group remembers its last reading or manual completion and preserves each
  story's line, choices, completion, and timestamp. Merely browsing a chapter or
  opening a story's cover does not change the resume target.
- Restart clears only the current story. Collection completion counts only
  published stories.
- Every listed story has **Mark as read / Mark as unread**. Changes update the
  completion count and persist across reloads. Marking read clears the saved
  position and choices and opens the ending screen directly on the next visit. Marking
  unread clears them and starts from the beginning. Marking read updates the
  collection's continuation point and recency, including for an unopened story,
  without creating progress in the next story. Other stories keep their saves.
- Read stories open at **You reached the end of this story**, including older
  saves that still contain an intermediate position. The completed story has no
  Continue reading button; **Read again** starts a new reading. Restarting, going back
  into dialogue, or selecting a history line marks the story unread again.
  Reaching the ending restores completion.
- Navigation aborts old script requests, rejects stale results, and stops sound,
  automatic reading, timers, animations, and open dialogs before reusing the stage.

Saves use browser-local `arknights.vn.v2`, separate from classic-reader settings
and translation-review notes. The shape is:

```js
{
  v: 2,
  preferences: { language: 'es', sound: false, volume: 55, nickname: '', speed: 45, autoSpeed: 1, motion: false },
  groups: {
    'main:main_0': {
      resume: 'obt/guide/beg/2_guide_to_home',
      updated: 1234567890,
      stories: {
        'obt/guide/beg/2_guide_to_home': {
          line: 42, answers: {}, read: false, updated: 1234567890,
          structure: '<SHA-256 of the command structure>'
        }
      }
    }
  }
}
```

Manual read/unread resets store `{ read: true }` or `{ read: false }`, without a
position or choices. An existing bookmark also retains its `updated` timestamp
as reading history. Manual completion sets the group's `resume` to the completed
story and updates the group's timestamp. The displayed continuation is resolved
from that point without writing a save for the next story. Older manual-only
saves with `resume: null` continue after their last marked story in game order.
Clearing a new mark removes its entry.
Manual completion shows the ending screen without generating branch answers;
**Read again** starts a fresh reading.

Canonical `storyTxt` IDs identify stories; `${category}:${collectionId}` identifies
save groups. An existing `arknights.vn.v1` prologue save and its preferences migrate
once; the original key is retained as a backup. Values and script positions are
validated on load. New saves include a command-structure fingerprint; a changed
script restarts with a notice instead of mapping an old position onto different
dialogue. A completed story retains its read status and opens the ending screen
without the old branch history if its script structure changed. Existing saves
without a fingerprint continue to migrate.

The reader retains progress even when a catalog omits a collection or story.
Only stories in the active catalog appear in the library and its resume links.
An optional `legacyStories` map under `arknights.vn.v2` holds v1 bookmarks whose
collections are still unknown. The reader assigns them by story ID when their
collections return. Existing v2 bookmarks take precedence.

Each write merges the latest stored progress, updating only the affected story or
settings. Storage events refresh library progress and read status in an open
player. If the browser denies access or a save is malformed, the reader leaves
the stored data untouched and keeps changes in memory for the tab. If storage is
full, the next save retries pending changes. A warning appears when a save fails.
Changes held only in memory are lost on reload. There is no cloud sync or
import/export. Moving to another path on the same origin retains local storage.

## Translation review

The last dialogue line of a choice branch has a lavender edge, distinct from the
amber marker on lines with review notes. A line with both markers keeps amber on
the left and lavender on the right. The branch marker includes a localized tooltip
and accessible description. In **History**, Doctor choices also have lavender
markers, making it easier to return to a decision and review another response.
These visual cues are always available; they do not pause Auto or change navigation.

Boundaries come from the script's conditional commands, including shared passages
inside a branch and branches that reach the ending. Choices with identical
continuations do not mark a branch end. Comparison and notes still use exact
physical source lines, so notes from different alternatives remain separate.

Each Spanish dialogue and choice offers an **EN/ES** comparison button and a
**note** button. Comparison changes only that line or set of choices, pauses
automatic reading, and leaves the story language, progress, and scene intact.
The next line returns to the selected story language. Comparison is disabled
when a compatible English source is unavailable; notes can still be taken.

The note editor shows both source texts and accepts a comment, a suggested
translation, or both. Noted lines are marked, and reopening a note lets you edit
or delete it. Notes preserve physical source lines, original text (including
markup and nickname placeholders), and the English source URL. New notes record
the URL requested by the loader, even when English was unavailable. Editing a
saved note retains its original snapshots and URL. Review notes do not modify
translations.

**Copy notes** exports a compact Markdown report grouped by scene. Each scene
lists its story key once, then the line numbers, speaker, Spanish text, comments
and proposals. The report includes the collection title when all notes belong
to it. English snapshots and source URLs stay in the saved notes.
If clipboard access fails, a dialog provides selected text for
manual copying. **Clear notes** removes all review notes, preserving reading
progress. The reader keeps `arknights.translationReviews.v1` on the same
browser and origin, so existing notes remain available and edits synchronize
between tabs. If another tab changes the same note, the
editor keeps the draft open and warns before it can overwrite or delete the
newer version. Storage failures also leave unsaved drafts in the editor and
show an error. Malformed saved notes are left untouched.
Review notifications float near the bottom of the viewport without shifting
breadcrumbs or resizing the story, including in fullscreen. They remain announced
to screen readers and do not intercept clicks; confirmations disappear after four
seconds, while storage warnings remain visible. Editor errors stay inside the dialog.

## Files and extension points

| File | Responsibility |
| --- | --- |
| `../index.html`, `reader.css` | Library/player shell, stage, responsive controls, dialogs |
| `index.html`, `paths.mjs` | Old VN entry redirect and module-relative URL resolution |
| `app.mjs`, `catalog.mjs` | Hash routing, navigation, collection progress, app lifecycle |
| `library.mjs`, `i18n.mjs` | Catalog views and Spanish/English UI strings |
| `covers.mjs`, `tools/cover-assets.json` | Collection artwork, CDN fallback, verified archive paths and source provenance |
| `assets/covers/` | Four generated collection covers, original reference banners, prompts and source/checksum records |
| `loader.mjs` | Independent language/audio loading, error classification, structure validation |
| `compatibility.mjs` | Command/variant/branch checks, language signatures, cover/audio discovery |
| `story-overrides.mjs` | Optional stable slugs and cover overrides; no playback allowlist |
| `data/catalog.json`, `data/audio.json`, `data/legacy-routes.json` | Published scenes, referenced sounds and bookmark aliases |
| `tools/build-catalog.mjs`, `tools/catalog-projection.mjs`, `tools/catalog-output.mjs`, `tools/source-metadata.mjs` | Bilingual publication checks, full and filtered builds, staged output validation |
| `tools/sync-english.mjs`, `tools/sync-english.py` | Preview/apply explicitly scoped English pinning with per-file provenance; Python forwards the same flags |
| `script.mjs` | Tag parsing, branches, scene state, timeline, progress validation |
| `reader.mjs` | Reusable player, rendering, transitions, controls, history |
| `fullscreen.mjs` | Native fullscreen, full-window fallback, view lifecycle and accessible toggle |
| `review.mjs`, `review-data.mjs` | Per-line comparison controls, note editor, legacy-compatible storage and Markdown export |
| `assets.mjs` | Existing CDN conventions, decoded image caches, image fallback, music/SFX |
| `characters.mjs` | Decoded character swaps, stable stage nodes and bounded sprite lookahead |
| `portraits.mjs` | History portrait preloading, viewport loading and decoded reveal |
| `storage.mjs` | Versioned grouped saves and legacy migration |
| `sources/en/`, `sources/provenance.json` | 153 pinned English AVG scripts and version 2 per-file origins/checksums |
| `tests/` | Parser/storage/catalog tests and Chromium integration checks |
| `COMMANDS.md`, `tools/audit-commands.mjs` | Reproducible command inventory across local game data and pinned sources |

The player parses lines, tags, sprites and predicates through an adapter with
an explicit directive allowlist. Unsupported directives fail visibly; this is
not yet a general AVG renderer. Nested predicates and advanced game effects need
additional work before enabling arbitrary scenes. Sprite positioning uses common
CSS anchors, not a global metrics database. Artwork/audio remain remote and
require network access; offline caching is not implemented.

To add a translated scene, pin its English counterpart, record publication
intent and rebuild metadata. No per-story loading configuration is needed. The first nonblank
background/CG is still recorded in source metadata; the opening screen now uses
the collection's cover. Add verified chapter/event/topic paths to
`tools/cover-assets.json` and rebuild the catalog to expand artwork coverage.
An optional `crop: { x, y, size }` defines a square window in source-image pixels
for covers with excessive margins, applied consistently wherever they appear.
Operator portraits and module icons are derived from the source tables. Archive
textures are pinned to the commit in `covers.mjs`; update that pin and the
manifest's provenance together when refreshing the archive asset snapshot.
Unknown commands, conditional/nested decisions, nonuniform scaling, unsupported
camera effects/page destinations, or unknown audio references prevent automatic
activation. Passing these checks establishes compatibility with the current
renderer. New content still needs visual QA. Look up numeric bookmarks in
`tools/catalog/routes.json` at the repository root. Stage codes and filtered
story positions cannot recover the original indices.

### Scene command coverage

- `CharacterCutin` keeps independent `widgetID` slots, uses the requested sprite,
  horizontal offset and width, and opens/closes with a center reveal or alpha
  fade. A command without `name` removes its slot. Cut-ins sit above the CG and
  normal characters; their snapshots survive Back, history, reload and language
  switches. Unvalidated styles remain gated. Portrait crops use the same common
  canvas anchors as normal sprites, rather than exact game UI metrics.
- `BackgroundTween` animates the background independently of `ImageTween`.
  Both honor explicit start/end positions, uniform scale, duration and blocking;
  nonblocking animation continues while dialogue is shown. Seeking or skipping
  uses the deterministic final transform.
- `ShowItem` uses the AVG items asset directory and a single centered overlay;
  another item replaces it and `HideItem` fades it away. Cut-ins and items wait
  for their artwork before beginning timed playback, with a 15-second bound,
  image fallback and a visible failure notice. Next and navigation cancel the
  wait. Reduced motion omits scripted animation/delay, including brief inserts.
- `PlaySound` supports looping named channels. `StopSound` cancels pending
  starts and fades only the specified channel; music and other channels keep
  playing. Named-channel replacement disposes the previous sound. Unnamed
  one-shots can overlap. Only active loops are restored when seeking or enabling
  sound; one-shots are never replayed by restoring a save. Muting and leaving a
  story dispose all sounds, fades and delayed starts. Audio restores from the
  start of a loop, not an exact playback timestamp.

The [command audit](COMMANDS.md) counts the 153 published Spanish files and
their 153 pinned English originals separately from unpublished translations
and archived material. The 99 legacy scripts, 13 upstream comparison copies
and five Integrated Strategies samples contain **14 unsupported families**.
The original 12 cover character actions and slots, multiline and popup dialogue,
subtitles and stickers, effects, image rotation and volume changes. The portrait
chat sample adds `Title` and `Div`. Its `Dialog(head, delay)` variant also needs
a dedicated adapter. All remain blocked pending validation. See the
[source archive](../tools/source-archive/README.md#presentation-details-for-future-scenes)
for additional presentation details from the retired reader.

The implementation follows the checked-in scripts and existing asset conventions.
The public [Mooncell rendering reference](https://github.com/MooncellWiki/arknights-story-player/blob/588a9baad8aed9250c9e8fe8d54a10616aa7630c/src/engine/rendering/PixiStoryRenderer.ts)
and [audio reference](https://github.com/MooncellWiki/arknights-story-player/blob/588a9baad8aed9250c9e8fe8d54a10616aa7630c/src/engine/audio.ts)
were also consulted for widget/channel lifecycle; this is not a claim of exact
in-game rendering parity. Rebuild the inventory with:

```sh
node vn/tools/audit-commands.mjs > vn/COMMANDS.md
```

## Loading behavior

Each translated catalog entry has generated `source` metadata: its format,
language URLs, file checksums, canonical command fingerprint, cover, audio keys,
and compatibility findings. URLs follow the canonical `storyTxt` path. Only AVG
scripts are supported. Other formats stay in the full inventory while
their adapters are under development.

Spanish, English, and audio requests settle independently, with 15-second request
timeouts and route cancellation. One failed language falls back to the other
with a visible notice; the unavailable option is disabled. Audio failure leaves
text readable. Retry during reading restores the current line and choices.
Missing files, network failures, unsupported scripts/formats, malformed scripts,
and language mismatches have distinct messages and a link back to the collection.
Permanent format/compatibility failures do not invite pointless network retries.

The loader verifies command fingerprints before applying saves or enabling
language switching. Text-only translation edits remain compatible. If sources
have different command structures, the incompatible version is disabled; it is
never used to interpret another version's line/choice IDs. Menu language remains
the user's preference even when a story falls back to the other language.

## Updating the catalog

The maintained full inventory and stable route registry live in `tools/catalog/`.
The inventory holds 998 collections and 2,670 stories in six categories.
A normal build validates both languages, structures, sound mappings and
publication intent before replacing the three files in `vn/data/`.

```sh
node vn/tools/build-catalog.mjs
```

Use a dedicated directory to preview the same release without changing the
served reader. Keep the optional report outside the site data directory.

```sh
node vn/tools/build-catalog.mjs --public --output-dir=/tmp/vn-public --report > /tmp/vn-public-report.json
```

For development, `--full` generates the entire six-category catalog and
requires a separate directory.

```sh
node vn/tools/build-catalog.mjs --full --output-dir=/tmp/vn-catalog-check
```

Both builds verify the archived tables, use the maintained inventory and routes,
and check requested stories against the previously released membership. See the
[publication and review workflow](../tools/catalog/README.md#publication-and-review)
for the two versioned state files and the steps for adding a scene.

To inspect normalization against the captured tables without adopting an update:

```sh
node tools/catalog/prepare-inventory.mjs --output-dir=/tmp/vn-inventory-candidate
```

The destination must be new. Review its change report before adopting candidate
inventory/routes. The captured tables contain 26 additional story keys that have
not been added to the released inventory. Existing aliases and unpublished routes
remain reserved. See [inventory contracts, source provenance, coverage findings,
and restoration commands](../tools/catalog/README.md).

For one authorized AVG story, use the exact key from the maintained inventory
and the reviewed 40-character upstream revision. Set `key` and `revision` in
your shell first. Prepare the translation memory and guarded overrides from
the export before applying. The apply command can contact the translation API
for uncached segments.

```sh
node vn/tools/sync-english.mjs --keys="$key" --revision="$revision" --report=/tmp/english-drift.json
node vn/tools/sync-english.mjs --keys="$key" --revision="$revision" --apply
node tools/seed-glossary.mjs --curated-only
node tools/translate.mjs --keys="$key" --export=/tmp/missing-segments.json
# Complete the translation and review the cache entries before applying.
node tools/translate.mjs --keys="$key" --apply
node tools/verify-es.mjs --keys="$key"
node tools/translate.mjs --keys="$key" --check
```

Sync is a dry-run unless `--apply` is present. Existing identities also require
`--refresh` to change. `--all` explicitly selects all local Spanish counterparts;
there is no implicit bulk operation. Translation, verification and catalog
metadata share checksum-verified pinned English and never refresh it implicitly.
`--check` compares existing Spanish to TM/override reconstruction without writes
or API calls; 11 historical gaps/differences remain recorded for reconciliation.
See the [source contract](../tools/source-archive/README.md) for actual flags,
mixed-revision provenance, recovery, legacy audit and future module/IS contracts.

The current English snapshot is recorded in `vn/sources/provenance.json`.
The six captured excel-table revisions remain unknown; their exact bytes are
preserved, and the source lock distinguishes them from the verified story-variable
snapshot. The original catalog's table revision also remains a provenance gap.
There are 116 runtime audio entries, including direct `Sound_Beta_2/...` paths.
Artwork/audio retain their existing providers and fallbacks. The root README's
ownership and unofficial fan-project notices apply here too.

### Publication and diagnosis

1. In [publication.json](../tools/catalog/publication.json), use `draft` and
   `hold` while work is in progress. Request publication with `translated`
   and `publish` only when the pair is ready. New translations default to
   `pending`. Follow the [review policy](../tools/catalog/README.md#publication-and-review)
   to mark a scene `reviewed`. Keep that status when correcting it.
2. Preview with `node vn/tools/build-catalog.mjs --public --output-dir=/tmp/vn-public --report > /tmp/vn-report.json`.
   Look up the exact key in `entries` and inspect `blockers` and `errors`.
   Resolve missing pins through the source workflow. Compare the reported
   physical line for mismatched tokens, branch values, unsupported variants
   and missing sound mappings. Keep unsupported formats on hold.
3. Run `npm run catalog` and `node vn/tools/audit-commands.mjs > vn/COMMANDS.md`.
   Inspect the public diff, including preserved aliases, then run the checks
   below. Use `npm run inventory -- --output-dir=/tmp/vn-new-inventory` only
   for a separate normalization preview in a fresh directory. It does not
   change the maintained inventory or select new stories for publication.

## Validation

Select the Node.js version in `.nvmrc` (24.22.2). Unit tests and packaging use
Node built-ins. Only the browser checks require the pinned Playwright 1.56.1
and its Chromium headless shell. Run these commands from the repository root.

```sh
npm ci --ignore-scripts
npx --no-install playwright install --only-shell chromium
npm run check
npm run test:publication
npm run test:browser
npm run test:media
```

On a fresh Linux CI runner use `playwright install --with-deps --only-shell chromium`
through the local Playwright CLI. Installation needs network access. The
[CI job](../.github/workflows/reader-checks.yml) then runs `npm run check`,
`npm run test:publication` and `npm run test:browser` with read-only repository permissions. These checks
need no translation API credentials. To publish a reviewed build, follow
[Deploy to GitHub Pages](../README.md#deploy-to-github-pages) in the root
README. Deployment uses a separate manual workflow.

- `npm test` runs the Node suites. `npm run verify` uses exact publication keys
  including guides, interludes and events. It verifies structure and runs
  read-only translation memory reconstruction. Known differences are reported
  only when the recorded Spanish and English hashes and diagnostic still match.
  A new discrepancy fails verification.
- `npm run package` rebuilds a public candidate from locked inputs and checks
  all three outputs against `vn/data/`. Regenerate and review stale data before
  retrying. It selects explicit runtime files, the published pairs, referenced
  local covers, favicon, compatibility redirect, `.nojekyll`, `LICENSE` and
  `NOTICE.txt`. The SHA-256 manifest is outside the web root at `dist/manifest.json`.
  `npm run check` runs the unit, verification and packaging steps in order.
- `npm run test:publication` builds and tests a disposable copy with a
  synthetic Operator Record. It uses an existing reserved key, simulated
  English download and sample Spanish text. It checks the held and pending
  states, runs the unit suite on the expanded catalog and exercises both
  answers in Chromium across the two paths. It leaves the checkout and
  `dist/site/` intact. See the [workflow](../tools/source-archive/README.md#adding-one-avg-story).
- `npm run test:browser` serves only `dist/site/` at `/` and `/arknights/`,
  with separate temporary browser profiles. Remote images are substituted
  or blocked, and audio preferences use a local WAV fixture. Future-category
  tests supply inventory and unpublished covers through explicit test routes.
  No test server falls back to the checkout for missing package files.
- `npm run test:media` separately exercises real artwork, audio and mirrors.
  It requires network access and can fail if a provider is unavailable. A pass
  on one machine gives no guarantee about provider uptime or other browsers.

To check one suite or a custom deployment path, use the following examples.
The default screenshot directory is `test-results/`. `VN_SCREENSHOTS` changes
it. `VN_BROWSER_PATH` and `VN_PLAYWRIGHT_MODULE` override the installed tools.
For source-only debugging, a direct `node vn/tests/migration.cjs` invocation
serves the checkout by default and still supports `VN_CANDIDATE_DATA`.

```sh
VN_BASE_PATH=/my/project/ VN_ARTIFACT=dist/site npm run test:browser -- migration regressions
npm run test:media -- covers
```

### Local release and recovery

Serve `dist/site/` with `python3 -m http.server 8000 --directory dist/site`.
Only that directory is a release candidate. The build leaves hosting and
repository configuration unchanged. Preserve a known-good output with its
manifest before any future deployment. Build a separate candidate with
`npm run package -- --output-dir=/tmp/vn-release`. The builder refuses to
replace unrelated files or a modified output. A leftover `.building` directory
indicates interrupted work. Inspect it, including any `previous/` backup,
before retrying. To roll back a local preview, serve the previous package's
`site/` directory on the same origin. Changes of origin require a separate
save and review transfer plan.

### Coverage

The regressions harness checks all 13 Darknights Memoir scene codes,
the DM-3/DM-5 mapping, DM-7's four anonymous choices, Scout attribution,
exact notes and preserved answers. It also checks the single 6-2 choice,
6-8 playback, the three identical 6-13 candy labels with distinct saved
branches and the numbered Yeti title in both languages.

The migration harness checks root and
project-path entry, both old VN URLs, classic bookmarks, hidden saves, review
URLs, multiple tabs and mobile layout. The browser harness checks the prologue,
all selected-path dialogue/choices, language switching, history, retry, mobile,
timed transitions, decoded audio, and autoplay. The navigation harness checks all
published categories, independent saves/migration, reload/Back/Forward,
stale-load cancellation, teardown, three complete selected paths, image requests and mobile layout. The loading harness checks a complete
selected path through every enabled story, completion saves, language switching,
ending links, transient and alternate-branch artwork and a sample from every
published collection. It also simulates
missing/failed languages, mismatched scripts, audio failures, unsupported scripts,
and retry during reading. Set `VN_FAILURES_ONLY=1` on a direct `node vn/tests/loading.cjs` run to isolate failures.
Unit tests cover original branching answers, bilingual source alignment across
all enabled scenes, every catalog route, malformed saves, group isolation,
request cancellation/timeouts, fingerprints, pinned-source checksums, and unknown
commands/variants. The scene harness checks timed cut-ins, the brief Ursus item
insert with a slow image request, independent background/foreground tweens,
both translated sound-stop sequences, overlay restoration and route teardown.
Unit tests also verify channel isolation, delayed-start cancellation and mute/
restore cleanup without fetching audio.
The character harness checks slow downloads and decoding, stable nodes on focus
changes, expression lookahead, mirror failures, duplicate sprites, cancellation,
cache eviction and data-saving mode. Set `VN_REAL_ART=1` on a direct `node vn/tests/characters.cjs` run to use real character
artwork for its desktop/mobile screenshots instead of local image fixtures.
The preferences harness checks global controls from the library, saved sound,
volume and text settings across stories/reloads, live volume without restarting
audio, music continuity on Back/Next/history/language changes, switching tracks,
silent covers, and background audio suspension using a local audio fixture.
It also checks localized slider labels, keyboard/touch adjustment, and desktop/mobile
layouts. Unit tests cover volume during crossfades, delayed sounds and mute/restore.
The Auto speed harness uses a controlled clock to check every playback rate,
live timer replacement, choices/completion, pauses, navigation cleanup, persistence,
localized labels and desktop/mobile/fullscreen layouts.
The fullscreen harness checks native entry/exit, Escape and focus restoration,
unchanged progress, settings/history/review dialogs, Space, localization, mobile
fallback, portrait/landscape layouts, scene proportions and late-request cleanup.
The history harness checks real character thumbnails, expressions, preloading,
slow downloads/decoding, repeated openings, reused nodes, mirror and missing-image
fallbacks, cancellation, accessible labels, stable scrolling and line selection
on desktop, mobile and fullscreen. Unit tests cover speaker focus and text-only
entries independently of translated names.
The review harness checks per-dialogue and choice comparison, stored classic
notes, concurrent VN tabs, source snapshots, note editing/deletion, clipboard
and manual export, notifications without layout shifts on desktop/mobile/fullscreen,
mobile layout, missing/misaligned sources, storage failures,
and route cleanup. Unit tests verify shared note IDs, raw source fields, the
Markdown format, and preservation of existing notes and reading progress.
Branch marker tests cover branch ends, noted lines, highlighted Doctor choices in
history, returning to a choice, unchanged Auto playback, exact bilingual notes,
keyboard controls and desktop/mobile/fullscreen layouts. Unit tests validate
boundaries in all 153 enabled stories and both languages, including shared passages
between conditional blocks.
The library harness checks one recent collection per category, continuation in
all three library locations after manual/natural completion, stopping at the
last story without reviving older chapters, manual read/unread
actions for published and pending-review stories, opening at the ending/beginning after
marking read/unread, older read flags with intermediate positions, rereading that
clears completion, cleared choices, reload, cross-tab resets, mobile and keyboard
controls, and storage errors.
The operator harness checks both operator indexes, aggregated lists and counts,
existing collection/story links, independent saves across records and modules,
search, localization, reload/Back/Forward, and mobile layout.
The keyboard harness checks Space with focused player buttons, links and selectors,
dialog close/focus restoration, native text input inside dialogs, held keys,
Enter for choices, starting from the cover, and normal library controls.
The IS topic harness checks topic counts, squad/story search, ordered sections,
combined progress, independent collection saves, existing links, breadcrumbs,
reload/Back/Forward, localization, and mobile layout. A translated-script fixture
also checks future VN availability, topic resume links, and the player's return
link without enabling untranslated IS stories in the catalog.
The cover harness checks decoding before reveal, reuse across language/filter/
progress updates, mirror caching, lazy loading, independent crops and late-load
cleanup. It also checks actual artwork in every category, all 17 recovered
images (covering the previous 25 unmapped collections), the migrated IS topics
and their inherited squad artwork, collection and player
covers, resume cards, mobile layout, raw-mirror fallback, local images under a
GitHub Pages subpath, simulated missing metadata, and continued access to stories
when both image mirrors fail. Unit tests require cover metadata for every catalog
collection and verify the preserved local images against their provenance.
