# Maintained story inventory

The site serves a translated-only catalog at `vn/data/catalog.json`.
The full development inventory remains here. Browser saves retain unpublished
records even when their stories are absent from the public catalog.

## Data contracts

| File | Contract |
|---|---|
| `inventory.json` | Version 1. All 998 released collections, 2,670 story IDs, six categories, operator identities, topic metadata, ordering, titles, covers, and source records. No runtime availability or human approval is inferred here. `sources` is keyed by canonical story ID. |
| `routes.json` | Version 1. Collection keys are `category:id`; story reservations are keyed by `storyTxt`. Operator slugs and all 2,670 legacy hash targets remain reserved even when an entry becomes unpublished or disappears upstream. |
| `publication.json` | Version 1. Each entry in `stories` uses the canonical story key and records translation state, publication intent and human review separately. |
| `published.json` | Version 1. Each entry in `groups` lists previously released keys for that `category:id`. Removing a key from the editable publication file cannot silently drop it from a release. |
| `source-lock.json` | Version 1. Repository, paths, known/unknown revisions, raw and archive SHA-256 checksums, lengths, and provenance limitations for seven exact table inputs. |
| `snapshots/*.json.gz` | Exact captured table bytes, compressed deterministically. Approximately 2.8 MB total. Retained build inputs, not runtime assets. |
| `coverage.json` | Reproducible source-type and category coverage, omitted source candidates, internal references, prose-field locations, and actionable source/renderer backlog. |

The initial inventory was extracted from the served catalog at commit
`27474e8ddea3d29941b8faa7437ea8d3b6c8faa3`; its original catalog checksum and
generation date are in `inventory.baseline`. Existing story identity, membership,
order and route spelling remain unchanged. Topic metadata is separately retained
in numeric game order for later publication of squads without a translated parent.

`inventory.sources[key]` records the source kind, expected format, exact JSON
pointers where available, expected English path or table field, module raw-text
checksum/artwork, pinned-English status, and legacy-language candidates. An AVG
format expectation is not a compatibility result. `not-fetched` is not evidence
that upstream English is missing. The translation working guide supplies the
documented review decisions copied into `publication.json`.

The S02 [source archive](../source-archive/README.md) supplements this inventory
with the 99-file legacy audit, exact IS samples, and module/IS format contracts.
`source-archive/formats.json` records all 219 IS presentation contracts and real
sample findings. Per-file English provenance is maintained separately in
`vn/sources/provenance.json`; inventory availability fields describe the captured
inventory baseline and are not a replacement for resolving current pinned bytes.

## Build without changing the served reader

From the repository root, generate the translated-only candidate and a separate
development report.

```sh
node vn/tools/build-catalog.mjs --public --output-dir=/tmp/vn-public --report > /tmp/vn-public-report.json
```

The preview has 153 scenes in ten collections across Main Story, Side Stories
and Vignettes. Its dedicated output directory contains three runtime files.

- `catalog.json` retains schema version 1 and the original order, IDs, slugs,
  source URLs and save fingerprints. It adds `story.review` and an explicit
  `topics` array. Only needed categories, operators and topics are included.
  A squad can use the parent topic's reserved URL, title and cover even if the
  parent has no listed stories. The older full catalog still works without this
  array. The `generated` date identifies the inventory baseline.
- `audio.json` contains only the 116 mappings the published scripts use. The
  locked variable table remains complete for later translations.
- `legacy-routes.json` has `v: 1` and an `aliases` object. Each frozen classic
  hash maps to a canonical VN hash or `null` for a known unpublished destination.
  Lookup must distinguish an absent key from `null`. For example, use
  `Object.hasOwn(aliases, hash)`. Do not infer the destination from a filtered
  index. The reader checks this file when opening old bookmarks.

With `--report`, stdout contains version 1 JSON with `entries` keyed by story
ID and a list of blocking `errors`. The summary and diagnostics go to stderr.
Each entry records the declared state, effective review, technical `eligible`
result and `blockers`. A null eligibility means the source was not inspected.
Source failures identify the story, file, reason and physical line when available.
The build exits nonzero on an invalid request or a regression. Keep the report
outside the runtime directory, as it covers the full inventory.

A normal build (also available as `--public`) writes the translated-only
catalog, audio and aliases to `vn/data/`. Use `--output-dir` for a preview.
The development build uses `--full`, keeps all six categories and requires
a separate directory. Both modes validate the selected bilingual scenes.
Neither catalog embeds numeric bookmarks in story records. The complete
mapping stays in `routes.json` and the reader uses `legacy-routes.json`.

```sh
node vn/tools/build-catalog.mjs
node vn/tools/build-catalog.mjs --full --output-dir=/tmp/vn-catalog-check
```

Both builds work offline using the locked inputs. The builder stages the files
in a sibling directory named `.<output-name>.catalog-build`, reads them back
and validates sources, routes, membership and audio together. It refuses to
replace unrelated files. For replacements it moves the old directory to
`previous`, promotes `next` and restores the old directory on a failed rename.
The two renames can briefly leave the output path absent. After an interrupted
build, stop any active writer and inspect the staging directory. If the output
path is missing, restore the intact `previous` directory before clearing staging.
If the path exists, verify its files before removing any retained backup.

To restore the exact raw tables into a **new** directory:

```sh
node tools/catalog/restore-tables.mjs /tmp/vn-locked-tables
node vn/tools/build-catalog.mjs /tmp/vn-locked-tables --output-dir=/tmp/vn-catalog-check
```

Restoration validates every archive and raw checksum first. It refuses an existing
destination directory. The optional builder table directory must match the lock;
passing newer files fails instead of silently refreshing source input.

## Publication and review

Publication is explicit and independent of file discovery. An omitted key defaults
to `untranslated`, `hold` and `unknown`. A typical new entry in
`publication.json` under `stories` looks like this.

```json
{
  "canonical/story_key": {
    "translation": "translated",
    "intent": "publish",
    "review": "pending"
  }
}
```

1. Retain the story and its route in the full inventory. Follow the
   [source workflow](../source-archive/README.md) for new originals and translations.
   Mark work in progress `translation: "draft"` with `intent: "hold"`. Use
   `intent: "blocked"` with a `reason` for unresolved issues. Neither state
   admits the story to the public catalog. A technically sound draft can stay held.
2. Set `translation: "translated"` and `intent: "publish"` to request publication.
   Use `review: "pending"` when awaiting human review. Run the public preview.
   A request requires a supported AVG source, local Spanish, checksum-verified
   pinned English, supported commands and branches in both, aligned physical
   lines, choices, resource arguments, protected markup and placeholders, and
   valid audio mappings. Non-AVG formats need an equivalent adapter before use.
   Pending and unknown review states can pass these checks. Broken drafts stay
   in the report without preventing valid requests.
3. Record human review separately. Use `unknown` where no decision is documented,
   `reviewed` for completed review without explicit scene approval and `approved`
   for documented approval. For the latter two, copy the reviewed pair's
   `source.hashes` into `reviewedHashes` with `es` and `en` fields. A changed or
   missing hash yields `pending` in the preview and a report note. The builder
   never writes a review decision. Approval of a single line does not approve a scene.
4. Keep `published.json` synchronized with accepted releases. It was seeded from
   the 153 playable scenes at `32ee1572`. It guards existing group membership
   even on a fresh checkout with no generated outputs. Add new keys when accepting
   a release. An intentional removal or move requires an explicit change to that
   baseline alongside the publication change. Previewing never advances it.

The initial review data uses the translation guide's explicit approvals of
4-4, 5-1, 5-6, 5-9, 6-1 and 6-5. The other Chapter 5 scenes have completed
review. Darknights Memoir, the remaining Chapter 6 scenes and Operational
Intelligence stories 1, 5 and 7 are pending. All other decisions remain unknown.
The library can use `story.review === "pending"` for an “Awaiting review” or
“Pendiente de revisión” label. Keep unknown and reviewed distinct from approved.
Build diagnostics belong in the development report.

## Prepare a source-inventory update

Normalization and runtime projection are separate operations:

```sh
node tools/catalog/prepare-inventory.mjs --output-dir=/tmp/vn-inventory-candidate
```

Use a new destination directory. This produces candidate inventory, route,
coverage and change reports without touching maintained or served files. It uses
the currently captured tables; updating those tables/lock is a separate source
refresh, not part of this command. Review all additions, missing entries,
metadata/order changes, provenance gaps and missing covers before adopting an
update. If a source entry disappears, its maintained record and route reservations
remain available. A reused numeric classic alias fails normalization rather than
being assigned to another story.

The captured tables currently propose **26 additional stories in nine additional
collections**, with no removed stories or changed existing story records/order.
Those additions have not been adopted into the released inventory or public
catalog. They remain recoverable in the snapshots and coverage report.

Never regenerate route history from a filtered public catalog. New slugs must be
allocated against the complete registry, including unpublished reservations.
Changes to classic numeric ordering do not change historical alias targets.

## Source provenance and coverage findings

The six captured `excel/` tables were fetched previously through an unversioned
`master` URL. Their original commit is unknown. On 2026-12-04 their bytes were
compared with the pinned English-story revision
`db6f9ef8046ad17dbebe3ff1d0dd88844a5bc78c`: all six differed. The captured
`story_variables.json` matched that revision exactly. The lock records these
results without assigning the English revision to unrelated table bytes.

The initial released catalog also predates these captured tables and was updated
selectively for Darknights Memoir. Its original table revision has not been
reconstructed. Exact captured snapshots permit offline reproduction of this audit;
they do not erase that historical provenance gap. No existing originals were refreshed.

| Table | Used by normalization | Additional findings / limits |
|---|---|---|
| `story_review_table` | `infoUnlockDatas` for chapters, events, vignettes and operator records | New source entries are reported separately from released inventory. Preserve `storySort` behavior and canonical `storyTxt`. |
| `story_review_meta_table` | Archive component AVG references resolved through `actArchiveResData.avgs.contentPath` | `avgId` can be an internal resource ID. Restoration rules/rewards are UI data. `trainingCampData` contains level references and tutorial descriptions, not automatically story-file paths. |
| `story_table` | Source-key census and derived chapter/event introductions | Tutorial/guide/video references outside collection lists are reported. Do not treat a video entry as an AVG script. |
| `character_table` | Playable `char_` identity, names, operator grouping and portraits | Gameplay descriptions/profile-like fields require a separate scope decision; no new profile category is invented. |
| `uniequip_table` | Non-default `charEquip` modules, `uniEquipDesc`, `uniEquipIcon` | Module stories are table prose. Default module descriptions and newer modules are retained as candidates, not invented `.txt` sources. |
| `roguelike_topic_table` | Topic entry/ending references, endbook parts and monthly chat/squads | Endbook/chat file formats and external backgrounds require fixtures. Encounter `choiceScenes`/`choices`, shop dialogue arrays, ending captions and other narrative fields are outside the current builder and retained in the snapshots. |
| `story_variables` | Named source/media variables, especially audio references | Keep the complete variable map for future stories; runtime audio remains limited to playable scripts. |

| Category | Collections | Stories | Source treatment |
|---|---:|---:|---|
| Main Story | 18 | 432 | AVG expected; 126 pinned English originals |
| Side Stories | 51 | 1,028 | AVG expected; 13 pinned originals; 19 legacy English candidates |
| Vignettes | 20 | 125 | AVG expected; 14 pinned originals; six legacy English candidates |
| Operator Records | 372 | 375 | AVG expected; English not fetched in this step |
| Operator Modules | 491 | 491 | Table prose with exact field/artwork references and raw-text checksums |
| Integrated Strategies | 46 | 219 | 31 AVG expectations; 188 endbook/chat references needing AVG/prose inspection |

The report retains **780 unlisted source candidates**: 387 story-file references
and 393 module descriptions (388 default modules and five newer modules). These
are not a claim that 780 additional playable stories exist. It also records 128
table-internal references without manufacturing script URLs. Prose-field counts
and representative pointers help identify additional narrative content without
silently including every gameplay description.

All 99 existing EN/JP/KR fallback scripts remain in place. The supplemental
source archive records comparison results: 62 match the pinned upstream revision,
13 differ and 24 are absent at that revision. Differing upstream bytes are archived
as well. Legacy English import is explicit; JP/KR are context only. Module prose
now has a versioned adapter and fixtures; real IS samples distinguish ordinary
AVG, raw prose and portrait dialogue. Rendering/publication remains gated with
concrete tasks in that archive and `coverage.backlog`.

## Validation and reader preservation

Use the [reader validation guide](../../vn/README.md#validation) to install
Chromium and the pinned dependencies. Run `npm run check` followed by
`npm run test:browser` for the packaged site. For a preview from the
checkout, build the candidate in `/tmp/vn-public` as described above and run
the checks below.

```sh
node --test tools/tests/*.test.mjs vn/tests/*.test.mjs
VN_CANDIDATE_DATA=/tmp/vn-public node vn/tests/migration.cjs
node vn/tests/operators.cjs
node vn/tests/topics.cjs
```

Browser harnesses use the existing `VN_PLAYWRIGHT_MODULE`, `VN_BROWSER_PATH` and
`VN_SCREENSHOTS` overrides documented in `vn/README.md`. The migration harness
serves the reader at `/` and `/arknights/` in isolated browser contexts. It
checks replacement redirects from `vn/` and `vn/index.html` and classic aliases. It
checks bilingual reading, choices, resume, legacy review edits, unpublished saves,
changes across tabs, corrupt storage, mobile layout and local request failures.
With `VN_CANDIDATE_DATA`, it also runs the same storage fixtures against the
preview and checks that hidden records cannot open stories. External media is
stubbed in the migration harness, so these checks
do not certify CDN availability or visual fidelity.

`vn/tests/fixtures/migration-storage.json` contains synthetic v1/v2 progress,
preferences, a Chapter 6 branch selection, module/IS read marks, and classic/VN
review-note snapshots. `vn/tests/fixtures/legacy-reviews.json` adds a classic
placeholder and an unpublished multiline note. Both fixtures use synthetic data.
Operator/topic harnesses
inject a full-inventory fixture with a bilingual stand-in script to retain
coverage of future categories independently of the public catalog.

Full route/category/cover invariants now run against `inventory.json`. Tests also
cover alias reordering, collisions with unpublished routes, retained missing
sources, checksummed archive restoration, source-pointer validity, and exact
compatibility projection. Keep these tests when the public projection changes.
