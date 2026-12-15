# Binary codec benchmark — preallocated target

Compares `@webreflection/utils/binary` with other projects that encode
JSON-shaped data, references and cycles into bytes. The primary use case is
reusing a caller-owned growable `SharedArrayBuffer` (or resizable
`ArrayBuffer`) across messages, not one-off binary conversion. In this suite
`utils/binary` is the full-coverage leader and the only full-coverage codec
that can automatically grow a caller-owned `SharedArrayBuffer` target.

The shared-target cases include JSON-shaped values, repeated object keys and
typed-array views over distinct buffers. `Date`, `ArrayBuffer` and typed-array
views are native in `utils/binary`; `Map`, `Set` and `Blob` are provided by
`binary/extras`. The sync comparison below does not include those extras, while
[`async.js`](./async.js) benchmarks the async Blob path against
`flatted-view/extras`.

`toJSON` is intentionally not used because it has no standard inverse and
cannot roundtrip. Unique symbol identity is also impossible to preserve across
payloads; only well-known/global identities and symbol descriptions are checked.

## Install

Dependencies live in this folder so the root project stays dependency-free:

```sh
cd test/benchmark
npm install
```

## Run

```sh
# all scales, 5 samples per measurement
npm run bench

# smaller/faster subset
npm run bench -- --quick

# only one scale: small | medium | large | all
npm run bench -- --scale=medium

# filter cases/codecs by substring
npm run bench -- --case=string --codec=cbor

# override samples and per-sample target duration
npm run bench -- --samples=7 --target=30

# save the Markdown report
npm run bench > results.md
```

The output is Markdown: case winners, a codec scoreboard, a total-time matrix,
a `utils/binary` SAB-vs-AB comparison, a cold-growth table and a capability
matrix.

### Async Blob comparison

```sh
npm run bench:async
npm run bench:async -- --quick
```

Compares `@webreflection/utils/binary` with `flatted-view/extras` on payloads
containing one or more `Blob`s. Encode includes `Blob.arrayBuffer()`; decode is
synchronous. Each codec starts from a target large enough for that case, so the
table measures codec overhead rather than buffer growth.

`flatted-view/extras` reserves a zero-filled `Uint8Array` for each Blob and
overwrites it once `arrayBuffer()` resolves. `utils/binary` instead appends the
resolved Blob intermediate after the root graph, so the Blob bytes are copied
only once.

## Preallocated target modes

Timed measurements use one preallocated `SharedArrayBuffer` per case, sized to
**4×** the largest encoded payload among the participating codecs, with a
**1 KiB** minimum and the **16 MiB** cap. The headroom covers worst-case direct
write reservations (for example, UTF-8 encoding reserves 3× the UTF-16 string
length), so no codec pays for buffer growth or a forced copy fallback during
the timed comparison.

- **`growable`** — can write into a target and grow it directly:
  `utils/binary`, `flatted-view (Shared)`.
- **`preallocated`** — writes directly into the target but expects enough
  capacity: `cborg` (`encodeInto`).
- **`copy`** — encodes into its own buffer, then copies the result into the
  target: `flatted-view`, `cbor-x`, `msgpackr`, `@msgpack/msgpack`, `v8`,
  `JSON`. `cbor-x`'s `useBuffer` accepts a SAB view, but its UTF-8 path
  requires a Buffer-backed target, so strings force the copy fallback.

Automatic growth is measured separately by the **cold first-message path**,
which starts from a fresh 1 KiB growable target.

`utils/binary` is measured against both steady-state target types:

- preallocated `SharedArrayBuffer`
- preallocated `ArrayBuffer`

The steady-state table shows SAB/AB overhead at the case capacity. The cold
table shows the cost of creating a fresh 1 KiB target, growing it, and encoding
the first payload.

## Fairness notes

- Times are **median encode-only + median decode-only**, measured separately
  with adaptive iteration counts targeting the requested duration.
- Decoders always read from the target buffer after the first encode.
- `cbor-x` and `msgpackr` are both measured with default settings and with
  `structuredClone: true`; only structured-clone variants are eligible for
  shared-reference/cycle cases.
- `JSON` and `v8` are reference baselines, not necessarily interoperable wire
  formats.
- Sizes are the bytes actually written into the target.
- Timed comparisons use the same preallocated SAB allocation for direct writes
  and copies, so growth is not part of the steady-state numbers.
- Unique symbols are encoded by description. Repeated references inside one
  payload are only preserved where the participant supports recursive values.

The scoreboard ranks codecs by case coverage first, then by geometric mean
relative to each case winner. That prevents a codec that only supports the
easy cases from appearing as the overall winner; the case matrix shows the
per-case results.

## Files

- `cases.js` — deterministic payload sizes and validators
- `codecs.js` — target adapters for each participant
- `benchmark.js` — sync runner, timing and Markdown tables
- `async.js` — Blob extras comparison against `flatted-view/extras`
