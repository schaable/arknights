# Story source contract

`../lib/story-source.mjs` supplies translation export/apply/check, verification,
English synchronization and VN metadata with the same source identity. Existing
AVG bytes, physical lines, segment offsets and runtime URLs are preserved.

## Resolution and provenance

- English AVG comes only from `vn/sources/en/<key>.txt`, checked against
  `vn/sources/provenance.json`. Missing, unregistered or changed originals fail.
  Ordinary translation/verification/build operations never fetch upstream text.
- Spanish stays at `gamedata/es_ES/story/<key>.txt`.
- Archived tables come from the seven checksummed `tools/catalog/snapshots/`
  files. Glossary seeding uses this same character table. Curated seed terms,
  NUL-based TM keys, masking and guarded scene overrides retain their behavior.
- Legacy material is a separate audited candidate, never an implicit fallback.
  Only `--from-legacy` imports local **English**. JP/KR remain context, never an
  English source. Module descriptions require the prose adapter, not a `.txt` URL.

Provenance version 2 records each file independently:

```json
{
  "v": 2,
  "files": {
    "canonical/story_key": {
      "format": "avg",
      "sha256": "<raw-byte SHA-256>",
      "source": {
        "kind": "git",
        "repository": "ArknightsAssets/ArknightsGamedata",
        "revision": "<40-character commit>",
        "path": "en/gamedata/story/canonical/story_key.txt"
      }
    }
  }
}
```

A legacy origin instead records `kind: "legacy"`, the audited
`gamedata/en_US/story/<key>.txt` path, its SHA-256 and `originalRevision: null`.
Unknown acquisition history stays unknown. The resolver also reads the old
single-revision manifest; `--migrate-provenance --apply` converts metadata without
changing any original. All 153 existing entries retain commit
`db6f9ef8046ad17dbebe3ff1d0dd88844a5bc78c` and their original hashes.

## Adding one AVG story

To rehearse the workflow offline, follow the [browser setup](../../vn/README.md#validation)
and run `npm run test:publication`. The rehearsal uses synthetic text and a
mock source revision in a temporary directory. All writes, including
translation memory, provenance and publication intent, stay in that copy.

For an actual selection, set `key` to the exact inventory key without an
extension and `revision` to a reviewed upstream commit. Confirm that
`inventory.sources[key]` describes an AVG story file. Read the entire
scene and surrounding context. Check who is speaking to whom, which
choices branch and what the renderer needs. Keep unsupported formats held.
Pin only new originals. Skip the two sync commands for an existing pin.

```sh
batch=$(mktemp -d)
node vn/tools/sync-english.mjs --keys="$key" --revision="$revision" --report="$batch/drift.json"
# Inspect the preview before applying the same revision.
node vn/tools/sync-english.mjs --keys="$key" --revision="$revision" --apply
node tools/translate.mjs --keys="$key"
```

Mark the draft as held. Maintain protected names in `CURATED_DNT` and
role labels in `CURATED_TERMS` in `tools/seed-glossary.mjs`. The
`--curated-only` flag appends missing entries while preserving current
names, wording and overrides. A bare invocation regenerates names from
the locked character table and can drop protected entries. Review that
operation separately. For scene-specific wording, use a guarded
`<key>::s<index>` override with the exact English source. Check all uses
of a shared translation before changing existing memory.

```sh
node tools/seed-glossary.mjs --curated-only
node tools/translate.mjs --keys="$key" --export="$batch/missing.json"
node tools/to-readable.mjs "$batch/missing.json" "$batch/readable.json"
```

Write `$batch/spanish.json` as a JSON array of translations in the exact
key order of `readable.json`. Preserve every `{TOKn}` and the semicolon
separators between options. Merge, re-export and confirm that
`remaining.json` is empty (`{}`) before applying offline. If there are
no missing segments to begin with, skip the merge.

```sh
node tools/merge-tm.mjs "$batch/missing.json" "$batch/spanish.json"
node tools/translate.mjs --keys="$key" --export="$batch/remaining.json"
```

After checking that no gaps remain, generate the selected script, verify
it against English and preview the requested publication.

```sh
node tools/translate.mjs --keys="$key" --apply
node tools/verify-es.mjs --keys="$key"
node tools/translate.mjs --keys="$key" --check
# Set the selected entry to translated, publish and pending when ready.
node vn/tools/build-catalog.mjs --public --output-dir="$batch/preview" --report > "$batch/report.json"
```

Follow the [publication workflow](../catalog/README.md#publication-and-review)
to keep drafts unlisted, validate a selected translation and protect earlier
releases. The command above creates a separate preview. Run
`npm run catalog` to update the local public catalog. Regenerate the audit
with `node vn/tools/audit-commands.mjs > vn/COMMANDS.md`. Check the
changed publication, aliases, source hashes and audio, then run the
[release checks](../../vn/README.md#validation). Inspect the new story in
both languages, try each alternative, reload, compare a note to the
physical source and check the artwork and sound with a network connection.
New translations default to `pending`. Keep the existing review status for
corrections. Update the published counts and advance the accepted release
list only when accepting a release.

Sync previews by default. `--keys=k1,k2` selects exact keys; `--all` explicitly
selects every local Spanish counterpart. Both require `--revision=<commit/ref>`
or `--from-legacy`. A ref is resolved once to a commit for that invocation; use
the resolved commit when applying the preview. Changing an existing source's
bytes **or origin** also requires `--refresh`. Unselected originals are never
downloaded or refreshed. `--report` records previous/new identities, raw hashes,
refresh requirements and compatibility blockers. Pinning is not publication.
The old Python entry point forwards these same flags; bare `--revision` no longer
implies a bulk refresh. `--root=<directory>` supports isolated workspaces.

`verify-es` fails missing English, source drift and empty selections. `--scope`
uses locked metadata for chapter patterns; events use exact `--keys`. Translation
dry-run/export/check are offline. `--apply` still calls the translation API only
for uncached segments. `--check` compares TM/override reconstruction with existing
Spanish and never writes files or calls an API. It currently exposes historical
reconstruction gaps in 11 of 153 stories; see `translation-reconstruction.json`.
All 153 pass pinned-source structural verification. Reconcile those gaps against
reviewed text before any bulk regeneration; do not overwrite the scripts to make
the check pass. These commands leave recorded reviews unchanged.

Sync validates the existing snapshot before fetching, guards against concurrent
edits, and stages backups plus a journal in `vn/sources/.sync-*`. It writes the
manifest last and rolls back caught write failures. A process/machine interruption
can leave a partial transaction. After stopping any active sync, inspect the
directory named by `vn/sources/.sync-lock` and restore the previous snapshot with:

```sh
node vn/tools/sync-english.mjs --recover=<absolute-journal-directory> --apply
```

Recovery refuses to overwrite later edits and retains the evidence on failure.
Keep the lock and backups until recovery succeeds. If interruption happened before
the lock received a journal path, no destination writes began; inspect the staging
directory before removing that empty lock. Normal dry-runs create no transaction.

## Legacy archive and restoration

`legacy.json` audits all **99** original files, including language, raw SHA-256,
upstream path, comparison commit/status, collection consumers, local duplicates
and unknown original revision. At the pinned comparison commit, **62 match,
13 differ and 24 return 404**. EN alone has 23 matches, two differences and eight
missing files. Every original remains in `gamedata/`; the 13 differing upstream
copies are also retained under `compared/`, relative to this manifest. A 404 only
establishes absence at that exact path/revision.

Eight auxiliary keys per language are outside maintained collection lists: two
`act13mini/level/` sub-scenes and six `act24side/training/` scenes. Preserve them;
validate their `PopupDialog`/`dialogHead` and training presentation before adding
them to a collection. Empty consumers do not imply disposable source material.

Re-run the upstream comparison into a **new** report directory to review changes:

```sh
node tools/audit-legacy-sources.mjs --revision=<40-character-commit> --date=YYYY-MM-DD --output=/tmp/legacy-audit/legacy.json
```

Raw archived scripts are already exact copies, not generated text. Restore a
missing legacy original from the repository's preserved file and verify its
manifest checksum. Restore table snapshots using the verified commands in
[the catalog guide](../catalog/README.md#build-without-changing-the-served-reader).
Six table acquisition revisions and the original catalog-table revision remain
unknown; exact archives do not imply a recovered upstream commit.

## Modules and Integrated Strategies

`../lib/source-adapters.mjs` defines `module-prose@1`, an explicit structured prose
format. It reads `equipDict[key].uniEquipDesc` unchanged and gives the whole field
one stable unit ID, `<key>#/equipDict/<key>/uniEquipDesc`. Source identity includes
the table SHA-256, raw-field SHA-256, nullable revision and exact JSON pointer.
Review locations are JSON fields, never invented physical AVG lines. Future
subdivision must version the adapter.

Tokens preserve CRLF/LF/CR, literal backslash escapes, quotes and square brackets.
Bare `<b>`, `<i>` and `<u>` have explicit tokens; other markup stays literal text.
A future renderer must render text tokens using `textContent`. Translation units
must match adapter/source/unit identity, newline/markup structure and placeholders.
The presentation retains `bg_room_2` and exact `uniEquipIcon`, using the module
artwork provider path. No fake Spanish module or synthetic AVG is published.

`formats.json` supplements the full maintained inventory with contracts for all
**491 modules and 219 IS entries**: 31 AVG expectations, 68 endbook parts and 120
monthly chats. IS backgrounds retain endbook `cgId` JSON pointers or the classic
`pic_<topicId>_1` monthly-chat rule. `samples.json` locks five exact English files
at the pinned revision; the scripts are retained under `samples/`.

| Representative source | Finding | Work required before publication |
|---|---|---|
| `uniequip_002_haak` | Table-backed module prose and module artwork | Structured bilingual prose loader/renderer; JSON-field review locations; actual module-art variant/fallback validation; reviewed Spanish and publication gate |
| `obt/rogue/rogue_2/endbook/endbook_rogue_2_1_1` | Raw prose, background `pic_rogue_2_48` | Raw-file prose units preserving physical review lines; `roguebackground` rendering; validated bilingual translation |
| `obt/rogue/rogue_2/monthrecord/month_chat_rogue_2_1_1` and `obt/rogue/rogue_3/monthrecord/month_record_rogue_3_1_1` | Raw monthly prose | Same prose path with the topic background rule; inspect each additional key |
| `obt/rogue/month_chat_rogue_1_1/month_chat_rogue_1_1_1` | `Title`, `Div`, and `Dialog(head, delay)` portrait chat | Dedicated chat adapter retaining portraits, timing, section text and physical review lines; do not treat ordinary AVG `Dialog` semantics as sufficient |
| `obt/roguelike/ro1/level_rogue1_entry` | Ordinary AVG sample | Selected pinning, reviewed Spanish and full bilingual publication validation |

Five samples establish examples, not compatibility for every IS file. The sync
command rejects inventoried non-AVG/unverified formats until their adapters are
implemented. Module `ShowItem` variants (`is_module=true` or `1`) remain gated.
Other omitted tutorials, encounter/shop prose and candidate source families stay
in the catalog coverage backlog. Reproduce the format report offline with:

```sh
node tools/audit-source-formats.mjs
node --test tools/tests/*.test.mjs vn/tests/*.test.mjs
```

## Presentation details for future scenes

The original reader at commit `afdbb133` used these exceptions. Check them
against the actual scene and assets before enabling a new translation.
The [command audit](../../vn/COMMANDS.md) counts only directives found in
local scripts, so some historical cases have no sample yet.

- The pinned [route registry](../catalog/routes.json) identifies three scenes
  whose choices used a portrait other than the Doctor's. DM-7 before combat
  (`activities/act9d0/level_act9d0_05_beg`) used `avg_npc_026#1$1`. VN review
  notes already attribute those choices to Scout. Check the speaker in
  `activities/act13d0/level_act13d0_st04` (`avg_4133_logos_1#1$1`) and
  `activities/act19side/level_act19side_st01` (`avg_128_plosis_1#1$1`)
  before adding any [speaker override](../../vn/story-overrides.mjs).
- Chapter 15 has two separate `obt/main/level_main_15-15_end_variation01`
  and `variation02` scripts. Both appeared as “15-17 After” using grey and
  light blue respectively. Keep their separate IDs, routes and save positions.
- Check sprite references against the locked story variables. The old lookup
  tried face and body defaults of 1, removed leading zeroes, and tried portrait
  variants with `char_`, `avg_` and an optional `_1` suffix. A historical
  mapping from `char_2006_weiywfmzuki` to `char_2006_fmzuki` was declared
  but unused. Verify an asset before applying a correction.
- For `CharSlot`, test left, middle and right and the short forms `l/m/r`,
  with focus on a single slot, all (`a`) or none (`n`). For `CGItem`, check
  center anchoring in `act48side` and bottom-center positioning elsewhere.
  Validate placement, transitions and restoration before supporting either.

### Renderer backlog

The [command audit](../../vn/COMMANDS.md) points to a local example and
physical line for every blocked command. The checks below describe how to
validate support. Confirm timing and placement against an actual scene
before enabling a command. Keep the original script and its line numbers.

| Example and fixture | Behavior to verify before publication |
| --- | --- |
| `act13mini_st01` lines 19 and 94, `act24side_05_end` line 61 | Check multiline dialogue, movement, character slots and focus. Compare expressions, history and positions before and after seeking and switching languages. |
| `act24side_04_end` line 163, `act24side_05_end` line 267, `act24side_03_beg` line 259 | Identify effect assets, layering and rotation. Verify transforms, skip, reduced motion, restoration and cleanup after navigation. |
| `act13mini_st02` line 540 and `act13mini_st05` line 190 | Determine the affected music and effects channels and fade durations. Test mute, volume changes, interruption and state restoration with the audio fixtures. |
| `act13mini_sub1-1_a` line 2, `act13mini_st04` line 564, `act24side_05_beg` lines 76–79 | Check popup, subtitle and sticker text, placement and clearing. Preserve translatable fields and verify exact bilingual review locations on desktop and mobile. |
| Portrait chat sample above, lines 1–3 | Check title and section boundaries, timed dialogue and portrait identity. Compare source lines, history, save and resume with a bilingual fixture before publishing. |

For omitted tutorials, story resources and encounter text, start with
[`coverage.json`](../catalog/coverage.json). Verify the source pointer
and expected format first. Use a fixture such as `obt/guide/beg/1a_guide_1to2`
for a story file and a locked `choiceScenes` record for a table field.
Preserve existing bookmark identities when assigning new routes. An
unresolved source or presentation stays on hold.
