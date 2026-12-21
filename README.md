# Unofficial Arknights Story Reader — Spanish Fan Translations

A static visual novel reader for AI-assisted Spanish fan translations of
Arknights. This project grew out of the [akgcc story reader](https://github.com/akgcc/akgcc.github.io).
The library opens at the site root and expands as Spanish scenes are added.

**[Open the story reader](https://schaable.github.io/arknights/)**

## Running locally

Serve the repository root over HTTP. The checked-in library needs no build step or backend.

```bash
python3 -m http.server 8000
```

Open <http://localhost:8000/>. The library and bilingual scripts load locally.
Artwork and audio use remote providers.

## Reading and review

The visual novel reader plays 153 published scenes in Spanish and English.
Progress is saved per chapter or collection in this browser. Old `/vn/` links
and classic bookmarks for published scenes open the corresponding story.
Unpublished bookmarks offer a way back to the library. Switching languages
keeps the same published scenes. The development inventory also preserves
Operator Records, Operator Modules and Integrated Strategies for future work.

Use the translation button to compare a line or choice with its English original.
The comment button saves a note or suggested correction. Existing notes remain
available on the same origin. Use the clipboard button to copy the report or the
eraser to clear the notes. See [the reader guide](vn/README.md) for controls,
bookmark compatibility and development.

## Translation status

- **Main Story** includes the Prologue and Chapters 1–6, including interludes.
  Chapter 6 review is complete for 6-1 and 6-5. The other stages await review.
- **Children of Ursus** has all seven stories translated.
- **Operational Intelligence** has all seven stories translated, three pending review.
- **Darknights Memoir** has all 13 scenes translated and awaiting review.

## Validate and package

The development tools use Node.js 24.22.2 and Playwright 1.56.1. From the
repository root, install the locked dependencies and Chromium once.

```sh
npm ci --ignore-scripts
npx --no-install playwright install --only-shell chromium
npm run check
npm run test:publication
npm run test:browser
npm run test:media
```

`npm run check` runs unit tests, verifies every requested bilingual pair
and builds the public site in `dist/site/`. It checks the generated catalog
against the tracked copy and writes SHA-256 checksums to `dist/manifest.json`.
Preview the package with `python3 -m http.server 8000 --directory dist/site`.
Only `dist/site/` is intended for static hosting. The package excludes the
translation tools, drafts, development inventory and private guides.

`npm run test:publication` rehearses adding a bilingual Operator Record in
a temporary copy. It checks the translation tools, draft visibility, reader
and saved progress without a translation API key or changes to the library.

The [browser checks](vn/README.md#validation) serve the package at both
`/` and `/arknights/`. The first group runs offline. The separate media
checks need network access for real art and audio. CI runs the offline
checks after dependency installation. It has no deployment step. Packaging
leaves the current Pages configuration unchanged.

## Translation tools

`tools/translate.mjs` uses `tools/glossary.es.json` and the translation memory
`tools/tm.es.json`, preserving script tags, IDs, and choice values. It reads
checksum-verified local English originals; new originals must be pinned explicitly.
Use `node tools/seed-glossary.mjs --curated-only` after adding protected
names or terms to the seed. See the [single-story workflow](tools/source-archive/README.md#adding-one-avg-story).
Replace `NN` with the two-digit chapter number.

```bash
node tools/translate.mjs --scope=main_NN                     # dry-run
node tools/translate.mjs --scope=main_NN --export batch.json # missing segments
node tools/translate.mjs --scope=main_NN --apply             # write translations
node tools/verify-es.mjs --scope=main_NN                    # verify pinned sources
node tools/translate.mjs --scope=main_NN --check             # compare TM reconstruction, no writes
```

For events and interludes outside the scope patterns, use `--keys` with the
exact story keys (comma-separated), such as
`--keys=activities/act9d0/level_act9d0_01_beg`.

`--apply` calls the translation API only for segments missing from the cache
and requires `ANTHROPIC_API_KEY` for those calls. It rejects incomplete
translations before writing a script.

For a new story, preview `node vn/tools/sync-english.mjs --keys=<key>
--revision=<commit>`, then repeat with `--apply`. Existing originals require
`--refresh` to change; unselected stories stay pinned. See the
[source contract and archive guide](tools/source-archive/README.md) for the full
workflow, provenance, legacy sources and gated module/IS formats. The read-only
reconstruction check currently records 11 historical TM gaps or wording differences.
Preserve existing Spanish while reconciling them. See the
[publication guide](tools/catalog/README.md#publication-and-review) for
drafts, human review and release checks. A translation appears only after
publication is requested and the bilingual checks pass.

## Credits and license

This is an unofficial, non-commercial fan project, unaffiliated with
Hypergryph/Yostar. The maintainer reviews AI-assisted fan translations
progressively. The [MIT license](LICENSE) covers the reader
software only. Arknights story content, its translations, and third-party assets
are not covered; rights to the original content remain with their owners.

The [distribution notice](NOTICE.txt) accompanies the software license.
The reader and its predecessors use these resources.

- [Aceship / AN-EN-Tags](https://github.com/Aceship/AN-EN-Tags)
- [ArknightsGameData](https://github.com/Kengxxiao/ArknightsGameData)
- [ArknightsGamedata](https://github.com/ArknightsAssets/ArknightsGamedata) supplies the pinned English originals and game tables.
- [ArknightsAssets2](https://github.com/ArknightsAssets/ArknightsAssets2) supplies archive covers.
- [Font Awesome](https://github.com/FortAwesome/Font-Awesome) supplied icons for the retired reader.
- [Arkwaifu](https://arkwaifu.cc/)
- [arkdata](https://github.com/akgcc/arkdata) supplies remote artwork, thumbnails and audio.
- [Arknight-voices](https://github.com/Aceship/Arknight-voices) supplies fallback audio.
- [anime-face-detector](https://github.com/hysts/anime-face-detector)

Support the upstream reader's developer:
[GitHub Sponsors](https://github.com/sponsors/NeverDecaf) ·
[Ko-fi](https://ko-fi.com/NeverDecaf).
