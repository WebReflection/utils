# Binary codec benchmark — growable target

Compares `@webreflection/utils/binary` with other projects that encode
JSON-shaped data, references and cycles into bytes. The target use case is a
growable shared buffer, not one-off binary conversion.

`Map`, `Set` and typed arrays are out of scope for the current comparison
cases. `toJSON` is intentionally not used because it has no standard inverse
and cannot roundtrip. `utils/binary` supports `Date` through a built-in custom
type, but `Date` is not part of the shared-target cases yet.
Unique symbol identity is also impossible to preserve across payloads; only
well-known/global identities and symbol descriptions are checked.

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

## Growable target modes

Every case starts with a fresh **1 KiB** growable target, capped at **16 MiB**.
A first probe grows it for `utils/binary`, then it is grown to the largest
encoded payload among the participating codecs before timed measurements. The
shared target is then the same buffer for every participant in that case.

- **`growable`** — writes into the target and can grow it automatically:
  `utils/binary`, `flatted-view (Shared)`.
- **`preallocated`** — writes directly into the target but expects enough
  capacity: `cborg` (`encodeInto`).
- **`copy`** — encodes into its own buffer, then copies the result into the
  target: `flatted-view`, `cbor-x`, `msgpackr`, `@msgpack/msgpack`, `v8`,
  `JSON`. `cbor-x`'s `useBuffer` accepts a SAB view, but its UTF-8 path
  requires a Buffer-backed target, so strings force the copy fallback.

Only `growable` codecs can follow a target that starts small and grows with the
payload. This is why the benchmark reports the **cold first-message path**
separately: it is the only comparison point that actually exercises automatic
growth.

`utils/binary` is measured in both growable-buffer variants:

- growable `SharedArrayBuffer`
- resizable `ArrayBuffer`

The steady-state table shows SAB/AB overhead after the target has grown. The
cold table shows the cost of creating a fresh 1 KiB target, growing it, and
encoding the first payload.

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
- Unique symbols are encoded by description. Repeated references inside one
  payload are only preserved where the participant supports recursive values.

The scoreboard ranks codecs by case coverage first, then by geometric mean
relative to each case winner. That prevents a codec that only supports the
easy cases from appearing as the overall winner; the case matrix shows the
per-case results.

## Files

- `cases.js` — deterministic payload sizes and validators
- `codecs.js` — target adapters for each participant
- `benchmark.js` — runner, timing and Markdown tables
