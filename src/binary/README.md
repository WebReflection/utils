# binary

A compact, self-describing binary codec for JSON-shaped object graphs written
into a **caller-owned growable buffer**.

It is designed for the `SharedArrayBuffer` / resizable `ArrayBuffer` use case:
the producer keeps one buffer, encodes directly into it, and publishes a
`Uint8Array` view of the result. There is no intermediate output allocation,
no second copy, and no `DataView` creation when decoding the view that
`encode()` returned.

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
- **Automatic growth** — resizing is done in 64 KiB steps, capped by
  `maxByteLength`.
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

When any registered custom has `async: true`, `encode()` returns a Promise that
resolves to the same live subarray after the async values have been appended.
`await` works for both sync and async results.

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

- `name` must be a string: it is written into the payload and must be portable.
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
| `bigint` | 64-bit native payload or wide ASCII hex |
| `string` | UTF-8, short-ASCII fast path, byte-length prefix |
| `symbol` | well-known, global, described/uniquely local, anonymous |
| `boolean`, `null` | one kind byte |
| `Array` | holes and `undefined` become `null` |
| plain `Object` | own string and symbol keys; `__proto__` is created as data |
| `Date` | native, encoded as epoch milliseconds |
| `ArrayBuffer` | native, fixed or resizable |
| `ArrayBufferView` | typed arrays and `DataView`; backing buffer is preserved |
| registered custom types | `is` / `to` / `from` registry |
| shared references | repeated values use `RECURSIVE` offsets |
| cycles | object and array cycles are preserved |

`Date`, `ArrayBuffer`, typed arrays and `DataView` are supported directly.
`Map` and `Set` are available through `binary/extras`:

```js
import binary from '@webreflection/utils/binary';
import extras from '@webreflection/utils/binary/extras';

const codec = binary(buffer).register(extras);
```

`Blob` remains out of scope by default and can be registered as a custom type.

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

A custom entry can set `async: true`. Its `to(value)` must then return a
Promise: the resolved intermediate is appended after the root graph and
`encode()` resolves once every appended value is written. On the wire the
intermediate is an `ASYNC` index; `decode()` reads the appended values after
the root and patches the reference in place, so `from()` receives the resolved
intermediate. Async values can appear anywhere, including inside synchronous
custom intermediates such as `Map` or `Set`.

Because the name is a string on the wire, local symbols and object identities
do not travel as type names. Use stable application names such as `"Point"` or
`"URL"`.

### Built-in extras

`binary/extras` registers `Map`, `Set` and `Blob`. `Blob` is an async custom
type: `encode()` resolves after its bytes and type are appended, while
`decode()` rebuilds it synchronously. All three preserve repeated references
through the regular `RECURSIVE` cache.

### Overriding native entries

Views, `ArrayBuffer` and `Date` are dispatched natively by their
`Symbol.toStringTag`. A typed array, `ArrayBuffer` or `Date` subclass that
overrides its tag skips the native entry and falls through to the custom
registry, where it can get a dedicated `is` / `to` / `from` converter. Native
`Date` has no tag by default, so an `undefined` tag means `Date`.

## Wire format

Every entry begins with a kind byte:

| kind | byte | payload |
| :-- | --: | :-- |
| `FALSE` | 0 | none |
| `TRUE` | 1 | none |
| `NULL` | 2 | none |
| `NUMBER` | 4 | tag + payload |
| `BIGINT` | 8 | tag + payload |
| `STRING` | 16 | number-encoded UTF-8 byte length + bytes |
| `DATE` | 20 | number encoding of epoch milliseconds |
| `SYMBOL` | 32 | string encoding of a portable representation |
| `OBJECT` | 64 | number-encoded size + key/value pairs |
| `BUFFER` | 68 | number-encoded byte length + max byte length + raw bytes |
| `ARRAY` | 128 | number-encoded length + items |
| `VIEW` | 132 | view type + byte offset + byte length + buffer entry |
| `CUSTOM` | 192 | string name + intermediate value |
| `ASYNC` | 196 | number-encoded async slot index |
| `RECURSIVE` | 255 | number-encoded byte offset |

Numbers use a tag byte whose width bits select `U8`, `I8`, `U16`, `I16`,
`U32`, `I32`, `U64`, `I64`, `F16`, `F32` or `F64`. Payloads are little-endian.
`U64`/`I64` integer payloads use the float64 bit pattern so every finite
JavaScript double roundtrips exactly.

Strings and symbols share the same UTF-8 representation; only the kind byte
differs. Symbols use a portable prefix:

```text
@name   well-known symbol, e.g. @iterator
#name   Symbol.for(name)
!desc   Symbol(desc), identity is local to the payload
?       Symbol()
```

Arrays are encoded as `[ARRAY][length][item...]`; objects as
`[OBJECT][size][key value...]`; repeated values as
`[RECURSIVE][offset]`. Offsets are relative to the codec base.

Typed arrays and `DataView` are encoded as:

```text
[VIEW][type][byteOffset][byteLength][buffer...]
```

`type` is the view's portable name (`Uint8Array`, `DataView`, ...). The backing
buffer follows as a normal value, so it can be shared through `RECURSIVE` with
other views and standalone buffers.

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

Async custom intermediates are encoded as
`[CUSTOM][string name][ASYNC][index]`. After the root graph, the resolved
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
- **Strings**: long strings are encoded once with `TextEncoder#encodeInto`
  after optimistically reserving `length * 3` bytes. On the Web,
  `TextEncoder#encodeInto` and `TextDecoder#decode` reject
  `SharedArrayBuffer` and resizable `ArrayBuffer` views, so the codec checks
  that once when it is created and falls back to encoding the string into a
  temporary `ArrayBuffer` (and copying decoded string bytes out) only there.
  Numbers, bigints, structure bytes and symbols remain copy-free. The maximum
  single encoded string is `(2 ** 32) / 3 - 10` UTF-16 code units.
- **Date**: encoded as epoch milliseconds. Invalid dates (`NaN` time) are
  rejected on encode; repeated `Date` references preserve identity.
- **Buffers**: `ArrayBuffer` values preserve their bytes, current
  `byteLength`, whether they are resizable, and `maxByteLength`.
  `SharedArrayBuffer` values are rejected for now.
- **Views**: typed arrays and `DataView` preserve their type, `byteOffset`,
  `byteLength` and backing buffer. The buffer follows the view as a normal
  value, so multiple views and a standalone buffer sharing the same
  `ArrayBuffer` decode to the same buffer instance. A decoded view uses an
  explicit length: JavaScript cannot distinguish a length-tracking view from
  an explicit-length one, so decoded views do not follow later buffer resizes.
- **Async**: a custom entry with `async: true` appends its resolved
  intermediate after the root graph. `encode()` returns a Promise only when
  such entries are present; `decode()` remains synchronous. Async values may
  appear inside synchronous custom intermediates, and repeated async
  references preserve identity.
- **Concurrency**: `encode()` is synchronous unless async entries are present;
  `decode()` is always synchronous. Only one encode may be in progress per
  codec. The codec does not synchronize concurrent producers/consumers of a
  `SharedArrayBuffer`; use `Atomics` or your own protocol around the published
  bytes.
- **Interoperability**: this is not CBOR or MessagePack. Use one of those when
  a cross-language wire format matters.

## Performance

The benchmark in [`test/benchmark`](../../test/benchmark/README.md) uses the
same growable target for every participant, starting at 1 KiB and growing to
the actual case size.

Headlines from the shared-target run:

- this codec is the only full-coverage participant that can grow the target
  automatically;
- it wins large ASCII strings, array cycles and symbols;
- native `v8` and `JSON`, plus optimized CBOR/MessagePack codecs, are faster on
  several plain payloads after they allocate and copy into the target;
- no case currently wins on encoded size; compact CBOR/MessagePack output is
  smaller.

That is the trade-off: direct growth into a caller-owned shared buffer versus a
faster allocation-and-copy path that requires the destination capacity up
front.

## Development

`src/binary` is covered by [`test/binary.js`](../../test/binary.js) and the
shared-target comparison suite in [`test/benchmark`](../../test/benchmark).
[`test/binary.html`](../../test/binary.html) is the browser harness for the
shared/resizable string fallback; serve it from a cross-origin-isolated origin
to exercise a growable `SharedArrayBuffer`.
