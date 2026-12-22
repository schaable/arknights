# Arknights Story Reader

[Read in Spanish or English](https://schaable.github.io/arknights/) · [Controls and review notes](vn/README.md)

## Run locally

Run all commands from the repository root.

```sh
python3 -m http.server 8000
```

Open <http://localhost:8000/>. Artwork and audio require internet access.

## Set up the tools

Use the Node.js version in [`.nvmrc`](.nvmrc).

```sh
npm ci --ignore-scripts
npx --no-install playwright install --only-shell chromium
```

On a fresh Debian or Ubuntu system, replace the second command with
`npx --no-install playwright install --with-deps --only-shell chromium`.

## Run tests

Run the [GitHub Actions checks](.github/workflows/reader-checks.yml) in order.

```sh
npm run check
npm run test:publication
npm run test:browser
```

- **Unit tests only** — `npm test`
- **Build and verify** — `npm run check`
- **Live artwork and audio** — `npm run test:media` after `npm run check`

## Deploy to GitHub Pages

1. Push to `main` and wait for **Reader checks** to pass.
2. From a clean checkout of that commit, run `npm run check`.
3. Run `python3 -m http.server 8000 --directory dist/site`. Preview the
   [built reader](http://localhost:8000/) and stop the server with Ctrl+C.
4. Run `sha256sum dist/manifest.json` or, on macOS,
   `shasum -a 256 dist/manifest.json`.
   Copy only the 64-character hash.
5. Open [Deploy reviewed VN reader](https://github.com/schaable/arknights/actions/workflows/deploy-reader.yml)
   and click **Run workflow**. Select `main`, paste the hash into
   `manifest_sha256` and click **Run workflow**.
6. Once the workflow succeeds, check the [live reader](https://schaable.github.io/arknights/).

## Work on translations

Preview missing translations and verify the Spanish text. Replace `main_01`
with the chapter you want to check.

```sh
node tools/translate.mjs --scope=main_01
node tools/verify-es.mjs --scope=main_01
```

[Add a story](tools/source-archive/README.md#adding-one-avg-story) · [Review and publish translations](tools/catalog/README.md#publication-and-review)

---

Unofficial fan project. [MIT license for the reader](LICENSE) · [Credits and content rights](NOTICE.txt)
