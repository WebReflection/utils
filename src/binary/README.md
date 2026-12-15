# binary

A compact, self-describing binary codec for JSON-shaped object graphs written
into a **caller-owned growable buffer**.

The core format targets JSON-compatible values, with native support for
`bigint`, symbols, `Date`, common `Error` types, `ArrayBuffer` and typed-array
/ `DataView` views. Other structured-clone-compatible types available in both
latest Node.js and browsers are opt-in through `binary/extras`.

## Primary goal: reusable growable buffers

The primary goal is to **reuse one caller-owned growable `SharedArrayBuffer` or
resizable `ArrayBuffer`** across messages, with the codec writing directly into
it and growing it only when needed. The producer keeps the same target, encodes
into it, and publishes a `Uint8Array` view of the result. There is no
per-message output allocation, no second copy into the shared target, and no
new `DataView` when decoding the view that `encode()` returned.

In the [`test/benchmark`](../../test/benchmark/README.md) suite, `binary` is
the **full-coverage leader** and the only full-coverage codec that can write
directly into and automatically grow a caller-owned `SharedArrayBuffer` or
resizable `ArrayBuffer`. Other codecs either allocate and copy, require
preallocated capacity, cannot represent the full graph feature set, or do not
support `SharedArrayBuffer` targets.

```js
import binary from '@webreflection/utils/binary';

const buffer = new SharedArrayBuffer(1024, {
  maxByteLength: 16 * 1024 * 1024,
});

const codec = binary(buffer);

const encoded = codec.encode({
  text: 'hello',
  values: [1, 2, 3n],
  again: 'hello',
});

encoded;              // live Uint8Array view over `buffer`
codec.decode(encoded); // { text: 'hello', values: [1, 2, 3n], again: 'hello' }
```

## Why this exists

Most general-purpose codecs return a freshly allocated `Uint8Array` or
`Buffer`. That is fine for one-off serialization, but it is the wrong shape for
a live shared buffer:

- it allocates a second full-size buffer;
- it requires a copy into the shared target;
- it creates a new `DataView` when decoding unless the caller manages one.

`binary` works the other way around. The buffer is the API.

- **Caller-owned target** — encode into a growable `SharedArrayBuffer` or
  resizable `ArrayBuffer`.
- **Automatic growth** — growth doubles from the current capacity with a
  64 KiB floor, capped by `maxByteLength`.
- **Fixed targets fail loudly** — a fixed buffer that cannot fit the value
  throws a `RangeError`.
- **Zero-copy output** — `encode()` returns a live `Uint8Array` subarray.
- **Browser-aware text** — native UTF-8 codecs are used directly where the
  platform accepts shared/resizable views; browsers copy only the string
  payload through a temporary `ArrayBuffer`.
- **DataView reuse** — decoding the exact view returned by `encode()` reuses
  the codec's existing `DataView`.
- **Recursive values** — repeated strings, symbols, arrays, objects and cycles
  use offset references instead of duplicating payloads.
- **Full value coverage** — finite numbers, bigint, strings, symbols, booleans,
  `null`, arrays and plain objects.

### No direct competitor in the benchmark

In [`test/benchmark`](../../test/benchmark/README.md), none of the
general-purpose comparison codecs (cbor-x, cborg, msgpackr, @msgpack/msgpack,
v8, JSON) can encode into an **automatically growing** caller-owned
`SharedArrayBuffer` or resizable `ArrayBuffer`:

- `cborg` can write into a preallocated target (`encodeInto`) but cannot grow it.
- `cbor-x` has a buffer-reuse path, but its UTF-8 path requires a
  Buffer-backed target, so strings force a copy.
- the others allocate a result and copy it into the shared target.

That is the niche this codec targets: a destination that starts small, grows on
demand, and stays owned by the application.

## Usage

### Growable `SharedArrayBuffer`

```js
const buffer = new SharedArrayBuffer(1024, {
  maxByteLength: 16 * 1024 * 1024,
});

const codec = binary(buffer);
const bytes = codec.encode(value);
```

### Resizable `ArrayBuffer`

```js
const buffer = new ArrayBuffer(1024, {
  maxByteLength: 16 * 1024 * 1024,
});

const codec = binary(buffer);
```

### Fixed buffer

```js
const codec = binary(new ArrayBuffer(1024));

codec.encode('fits');     // OK
codec.encode('too large'); // RangeError, not a partial write
```

### Non-zero base offset

`byteOffset` is fixed when the codec is created:

```js
const codec = binary(buffer, 64);
const bytes = codec.encode(value); // writes at byte 64
codec.decode(bytes);               // reads from that same base
```

## API

The default export is a factory:

```js
const codec = binary(buffer, byteOffset = 0);
const { encode, decode, register } = codec;
```

Custom types are attached after creation. `register()` returns the same codec
reference, so bootstrapping a writer/reader pair can stay inline:

```js
const extras = [
  ['Point', {
    is: value => value instanceof Point,
    to: value => [value.x, value.y],
    from: ([x, y]) => new Point(x, y),
  }],
];

const writer = binary(buffer).register(extras);
const reader = binary(buffer).register(extras);
```

Passing the same extras definitions to each reference gives them a shared
custom-type contract while each codec keeps its own small registry. Natively
supported values such as `Date`, `ArrayBuffer`, typed arrays and `DataView`
need no registration.

### `encode(value)`

Writes one value at the codec base and returns a `Uint8Array` subarray of the
bytes that were written.

When any registered custom `to(value)` returns a thenable, `encode()` returns
a Promise that resolves to the same live subarray after the async values have
been appended. No `async` flag is needed; `await` works for both sync and async
results.

The returned array is a **live view**, not a copy. If it must survive the next
`encode()`, clone it first:

```js
const stable = codec.encode(value).slice();
```

### `decode(value)`

Decodes the first entry in a `Uint8Array` or subarray. Passing the view
returned by `encode()` reuses the codec's `DataView`. A fresh copy gets its own
bounded `DataView`.

Async values are resolved synchronously during `decode()`: the appended values
are read after the root graph and the lazy references are patched in place. No
Promise is returned.

`decode()` has no default argument: pass the encoded view, or a fresh
`Uint8Array` containing the encoded entry.

### `register(entries)`

Registers custom value types on this codec instance. Each entry is
`[name, { is, to, from }]`:

```js
codec.register([
  ['Point', {
    is: value => value instanceof Point,
    to: value => [value.x, value.y],
    from: ([x, y]) => new Point(x, y),
  }],
]);
```

- `name` must be a non-empty string: it is written into the payload and must be portable.
- `is(value)` recognizes the custom type.
- `to(value)` returns an intermediate value supported by the codec.
- `from(intermediate)` reconstructs the custom value.

The entry shape is exported for TypeScript consumers:

```ts
import type { Custom, Extras } from '@webreflection/utils/binary';
```

`Custom` is one `{ is, to, from }` entry; `Extras` is the iterable of
`[string, Custom]` pairs accepted by `register()`.

`register()` returns the codec, so calls can be chained. Duplicate names and
malformed custom entries (missing `is` / `to` / `from`) throw a `TypeError`.

`Date` is a native type: it roundtrips as a `Date` instance, not as an ISO
string, and does not need an extra.

## Supported values

| value | notes |
| :-- | :-- |
| finite `number` | canonical integer width, lossless F16/F32/F64 narrowing |
| `bigint` | 64-bit native payload or packed wide bytes |
| `string` | UTF-8, dedicated short-ASCII kind, byte-length prefix |
| `symbol` | well-known, global, described/uniquely local, anonymous |
| `boolean`, `null` | one kind byte |
| `Array` | holes and `undefined` become `null` |
| plain `Object` | own string and symbol keys; `__proto__` is created as data |
| `Date` | native, encoded as epoch milliseconds |
| `Error` | native common Error subclasses, stack, cause, `AggregateError` and `DOMException` |
| `ArrayBuffer` | native, fixed or resizable |
| `ArrayBufferView` | typed arrays and `DataView`; backing buffer is preserved |
| registered custom types | `is` / `to` / `from` registry |
| shared references | repeated values use `RECURSIVE` offsets |
| cycles | object and array cycles are preserved |

`Date`, `Error`, `ArrayBuffer`, typed arrays and `DataView` are supported
directly. `Map`, `Set`, `Blob`, `File` and `RegExp` are opt-in through
`binary/extras`:

```js
import binary from '@webreflection/utils/binary';
import extras from '@webreflection/utils/binary/extras';

const codec = binary(buffer).register(extras);
```

Register only `map`, `set` and `regexp` when `encode()` must stay synchronous.

### Why not `toJSON`?

`toJSON()` is intentionally not used. It is a **one-way projection**: there is
no standard `fromJSON()` that reconstructs the original type. Encoding through
`toJSON()` would silently turn class instances into plain objects or strings,
so the value could not roundtrip.

`Date`, the notable native exception, has its own native entry and roundtrips
as a `Date` instance. Types that provide `toJSON()` but no inverse should be
registered as custom types with an explicit `from` implementation.

## Custom types

Custom values are encoded as:

```text
[CUSTOM][string name][intermediate value]
```

The intermediate value is a normal codec value, so it can contain strings,
numbers, arrays, objects, shared references, other custom types, and so on.
Repeated custom references use the regular `RECURSIVE` cache and preserve
identity within the payload.

`to(value)` may return a thenable; it is detected automatically, so no `async`
flag is required (an `async` property is ignored for compatibility). The
resolved intermediate is appended after the root graph and `encode()` resolves
once every appended value is written. On the wire the intermediate is an
`ASYNC` index; `decode()` reads the appended values after the root and patches
the reference in place, so `from()` receives the resolved intermediate. Async
values can appear anywhere, including inside synchronous custom intermediates
such as `Map` or `Set`. `from()` is always called synchronously by decode; an
async `from()` would return its Promise as the decoded value instead of being
awaited.

Because the name is a string on the wire, local symbols and object identities
do not travel as type names. Use stable application names such as `"Point"` or
`"URL"`.

### Built-in extras

Every extras entry is bootstrapped from its native constructor when available.
When a constructor is missing, its named export remains a valid `[name, Custom]`
tuple using shared `is: () => false` / no-op `to`/`from` functions, and it is
omitted from the default `extras` array.

`binary/extras` exports `map`, `set`, `file`, `blob` and `regexp`
individually, plus the default array that registers all available entries:

```js
import extras, { map, set, regexp } from '@webreflection/utils/binary/extras';

binary(buffer).register([map, set, regexp]); // no File/Blob, encode stays synchronous
binary(buffer).register(extras);             // Map, Set, File, Blob and RegExp
```

`RegExp` preserves `source`, `flags` and `lastIndex`. `File` and `Blob` are
async custom types: `encode()` resolves after their bytes and metadata are
appended, while `decode()` rebuilds them synchronously. `File` preserves
`name`, `type` and `lastModified`; `File` is registered before `Blob` so it is
not encoded as a plain `Blob`. All five preserve repeated references through
the regular `RECURSIVE` cache.

#### Web structured-clone extras

The module also exports web-only entries for `ImageData`, `DOMMatrix`,
`DOMMatrixReadOnly`, `DOMPoint`, `DOMPointReadOnly`, `DOMRect`,
`DOMRectReadOnly`, `DOMQuad` and `FileList` as `imageData`, `domMatrix`,
`domMatrixReadOnly`, `domPoint`, `domPointReadOnly`, `domRect`,
`domRectReadOnly`, `domQuad` and `fileList`. The default `extras` array includes
the ones available in the current environment.

Web entries follow the same constructor-presence bootstrap: when available they
use native conversion paths, and when missing they become the shared no-op
placeholder tuple. `FileList` is async because it reads `File` bytes. Types
that cannot be reconstructed synchronously (such as `ImageBitmap`) or are
transfer-only (`OffscreenCanvas`) are intentionally not included.

### Overriding native entries

The custom registry is checked first for every non-null, uncached object, so a
registered converter can override arrays (including `Array` subclasses), typed
arrays, `ArrayBuffer`, `Date`, `Error` and Node/Bun `Buffer`. If no custom
matches, native runtime types are encoded directly. A view subclass that
overrides its `Symbol.toStringTag` without a registered converter is rejected
as an unsupported view type. By default Node/Bun `Buffer` is normalized to a
portable `Uint8Array` from its own byte range rather than the shared 64 KiB
slab.

## Wire format

Every entry begins with a kind byte:

| kind | byte | payload |
| :-- | --: | :-- |
| `FALSE` | 0 | none |
| `TRUE` | 1 | none |
| `NULL` | 2 | none |
| `NUMBER` | 4 | tag + payload |
| `BIGINT` | 8 | tag + payload |
| `STRING` | 16 | number payload: UTF-8 byte length, then bytes |
| `DATE` | 20 | number payload: epoch milliseconds |
| `ASCII` | 24 | one-byte length + short ASCII bytes |
| `SYMBOL` | 32 | string encoding of a portable representation |
| `OBJECT` | 64 | number payload: size, then key/value pairs |
| `BUFFER` | 68 | number-encoded byte length + max byte length + raw bytes |
| `ERROR` | 80 | error type id + name + message + stack + cause (+ errors) |
| `ARRAY` | 128 | number payload: length, then items |
| `VIEW` | 132 | view type id + byte offset + byte length + buffer entry |
| `CUSTOM` | 192 | string name + intermediate value |
| `ASYNC` | 196 | number payload: async slot index |
| `RECURSIVE` | 255 | number payload: byte offset |

Numbers use a tag byte whose width bits select `U8`, `I8`, `U16`, `I16`,
`U32`, `I32`, `U64`, `I64`, `F16`, `F32` or `F64`. Payloads are little-endian.
`U64`/`I64` integer payloads use the float64 bit pattern so every finite
JavaScript double roundtrips exactly.

`ARRAY`, `OBJECT`, `ASYNC` and `RECURSIVE` fold their kind byte into that
number entry instead of writing a separate `NUMBER` kind. Their headers are
therefore `[kind][width tag][payload]`, not
`[kind][NUMBER][width tag][payload]`.

Short ASCII strings (fewer than 62 UTF-16 code units) use a dedicated kind:

```text
[ASCII][u8 byte length][ascii bytes]
```

This saves a byte compared with the generic string header and lets decode read
the length directly without parsing a nested number entry. Longer or
non-ASCII strings use:

```text
[STRING][number byte length][utf8 bytes]
```

Symbols use the generic string representation with their own kind byte and a
portable prefix:

```text
@name   well-known symbol, e.g. @iterator
#name   Symbol.for(name)
!desc   Symbol(desc), identity is local to the payload
?       Symbol()
```

Arrays are encoded as `[ARRAY][number length][item...]`; objects as
`[OBJECT][number size][key value...]`; repeated values as
`[RECURSIVE][number offset]`. Offsets are relative to the codec base.

Typed arrays and `DataView` are encoded as:

```text
[VIEW][type id][byteOffset][byteLength][buffer...]
```

`type id` is a stable byte, so the view name is never repeated on the wire:

| id | type | id | type |
| --: | :-- | --: | :-- |
| 0 | `Int8Array` | 7 | `Float16Array` |
| 1 | `Uint8Array` | 8 | `Float32Array` |
| 2 | `Uint8ClampedArray` | 9 | `Float64Array` |
| 3 | `Int16Array` | 10 | `BigInt64Array` |
| 4 | `Uint16Array` | 11 | `BigUint64Array` |
| 5 | `Int32Array` | 12 | `DataView` |
| 6 | `Uint32Array` | | |

A runtime without `Float16Array` simply cannot encode or decode id `7`; the
remaining ids do not shift. The backing buffer follows as a normal value, so it
can be shared through `RECURSIVE` with other views and standalone buffers.

Buffers are encoded as:

```text
[BUFFER][byteLength][maxByteLength][bytes...]
```

`maxByteLength` is `0` for a fixed buffer, otherwise the buffer's
`maxByteLength`. A non-zero `maxByteLength` recreates a resizable buffer; a
`maxByteLength` of `0` does not. `bytes` is the entire buffer. This keeps the
view's `byteOffset`, its length, the buffer size and bytes outside the view.
`SharedArrayBuffer` values and views are rejected.

`Date` entries are encoded as `[DATE][number milliseconds]` and roundtrip as
`Date` instances.

Error entries are encoded as:

```text
[ERROR][error type id][name][message][stack][cause][errors?]
```

`name`, `message`, `stack` and `cause` are normal encoded values; absent
`stack`/`cause` use `null`. `errors` is appended only for `AggregateError`.
Error type ids are stable:

| id | type | id | type |
| --: | :-- | --: | :-- |
| 0 | `Error` | 5 | `TypeError` |
| 1 | `EvalError` | 6 | `URIError` |
| 2 | `RangeError` | 7 | `AggregateError` |
| 3 | `ReferenceError` | 8 | `DOMException` |
| 4 | `SyntaxError` | | |

Bigints outside the signed/unsigned 64-bit range are encoded as:

```text
[BIGINT][GR8U|GR8I][number byte length][raw bytes]
```

`GR8U`/`GR8I` carry the sign and `raw bytes` are the big-endian unsigned
magnitude. The length is a normal number entry, so wide bigints have no
one-byte size cap and use roughly half the bytes of an ASCII hex payload.

Async custom intermediates are encoded as
`[CUSTOM][string name][ASYNC][number index]`. After the root graph, the resolved
intermediates are appended in index order. Decode reads them sequentially after
the root and patches every reference; the count is derived from the highest
`ASYNC` index and extends dynamically if an appended value references a new
slot.

## Semantics and limits

- **Numbers**: `NaN` and `±Infinity` are rejected. Signed zero is preserved.
- **Undefined**: top-level `undefined` is rejected; nested `undefined` and
  array holes encode as `null`.
- **Symbols**: well-known and `Symbol.for` symbols preserve identity.
  Local/unique symbols can only preserve identity through `RECURSIVE`
  references inside the same payload; across payloads they decode as new
  symbols with the same description. `#name` uses the global symbol registry.
- **Strings**: short ASCII strings use the one-byte `ASCII` kind and are
  decoded directly from their short byte range. Other strings use
  `TextDecoder`. Empty and 1–2 byte strings are always inline because their
  entry is no larger than a `RECURSIVE` reference. Long strings are encoded once with
  `TextEncoder#encodeInto` after optimistically reserving `length * 3` bytes.
  On the Web,
  `TextEncoder#encodeInto` and `TextDecoder#decode` reject
  `SharedArrayBuffer` and resizable `ArrayBuffer` views, so the codec checks
  that once at module load and falls back to encoding the string into a
  temporary `ArrayBuffer` (and copying decoded string bytes out) only there.
  Numbers, bigints, structure bytes and symbols remain copy-free. The maximum
  single encoded string is `(2 ** 32) / 3 - 10` UTF-16 code units.
- **Date**: encoded as epoch milliseconds. Invalid dates (`NaN` time) are
  rejected on encode; repeated `Date` references preserve identity.
- **Errors**: common built-in Error subclasses preserve their constructor,
  `name`, `message`, `stack` and `cause`; `AggregateError` also preserves its
  `errors`; `DOMException` preserves its name and message. Custom Error
  subclasses can be handled by registered converters; otherwise they fall back
  to `Error`. Repeated Error references preserve identity.
- **Buffers**: `ArrayBuffer` values preserve their bytes, current
  `byteLength`, whether they are resizable, and `maxByteLength`.
  `SharedArrayBuffer` values are rejected for now.
- **Views**: typed arrays and `DataView` preserve their type, `byteOffset`,
  `byteLength` and backing buffer. The buffer follows the view as a normal
  value, so multiple views and a standalone buffer sharing the same
  `ArrayBuffer` decode to the same buffer instance. A decoded view uses an
  explicit length: JavaScript cannot distinguish a length-tracking view from
  an explicit-length one, so decoded views do not follow later buffer resizes.
  Node/Bun `Buffer` values are encoded from their own byte range, not the
  shared 64 KiB slab, and by default decode as `Uint8Array`; a registered
  custom converter can override that behavior. Custom `Symbol.toStringTag`
  values do not affect native dispatch.
- **Async**: a `to()` returning a thenable appends its resolved intermediate
  after the root graph. `encode()` returns a Promise only then; `decode()`
  remains synchronous. Async values may appear inside synchronous custom
  intermediates, and repeated async references preserve identity. `from()` is
  never awaited: an async `from()` returns its Promise as the decoded value.
- **Concurrency**: `encode()` is synchronous unless an async `to()` is present;
  `decode()` is always synchronous. Only one encode may be in progress per
  codec. The codec does not synchronize concurrent producers/consumers of a
  `SharedArrayBuffer`; use `Atomics` or your own protocol around the published
  bytes.
- **Interoperability**: this is not CBOR or MessagePack. Use one of those when
  a cross-language wire format matters.

## Performance

The benchmark in [`test/benchmark`](../../test/benchmark/README.md) preallocates
the same shared target for every participant at 4x the largest encoded payload,
with the first-message growth path measured separately.

Headlines from the shared-target run:

- this codec is the full-coverage leader across the 16-case suite and the only
  full-coverage participant that can grow the target automatically;
- it wins short/1 KiB/64 KiB ASCII strings, array cycles, wide BigInt and
  symbols;
- native `v8` and `JSON`, plus optimized CBOR/MessagePack codecs, are faster on
  several plain payloads after they allocate and copy into the target;
- no case currently wins on encoded size; compact CBOR/MessagePack output is
  smaller.

That is the trade-off: direct writes into a reusable caller-owned shared buffer
versus a faster allocation-and-copy path for codecs that do not own the target.

## Development

`src/binary` is covered by [`test/binary.js`](../../test/binary.js) and the
shared-target comparison suite in [`test/benchmark`](../../test/benchmark).
[`test/binary.html`](../../test/binary.html) is the browser harness for the
shared/resizable string fallback; serve it from a cross-origin-isolated origin
to exercise a growable `SharedArrayBuffer`.
