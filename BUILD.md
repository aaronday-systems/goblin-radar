# Source and rebuild

The [entry module](entry.ts) exposes the selected functions. The package includes the [trace analyzer](packages/agent/src/), [answer checks](packages/degeneracy/src/), shared types, [Dandy and supporting CLI modules](packages/cli/src/), and [record comparison](packages/scam-analysis/src/). This is not a drop-in replacement for the complete CLI, phone app, service or command broker.

The bundled CommonJS file in `packages/cli/dist/` is ready to run. Keep the [schemas](schemas/) in their original location: Dandy loads them at runtime. Third-party components retain [their own notices](THIRD_PARTY.txt).

To rebuild in a fresh copy with Node.js 22.14+ and npm, run the following. Only the dependency installation needs the npm registry or a populated cache.

```sh
shasum -a 256 packages/cli/dist/goblinradar.cjs THIRD_PARTY.txt > before.sha256
npm ci
npm run build
shasum -a 256 -c before.sha256
npm test
npm run demo
```

To verify the downloaded bytes on macOS, run this beside the ZIP and its checksum file **before** extraction:

```sh
shasum -a 256 -c SHA256SUMS
unzip goblinradar-0.2.0-archive.2.zip
```

A checksum detects different bytes. It does not establish who produced the archive.
