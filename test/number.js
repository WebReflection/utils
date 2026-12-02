import {
  typed,
  untyped,
  sizeOf,
  U8,
  I8,
  U16,
  I16,
  U32,
  I32,
  U64,
  I64,
  F16,
  F32,
  F64,
  BU64,
  BI64,
  GR8U,
  GR8I,
} from '../src/number.js';

const assert = console.assert;
const same = (a, b) => typeof b === 'bigint' ? a === b : Object.is(a, b);

const check = (value, tag, size) => {
  const bytes = typed(value);
  assert(bytes && bytes[0] === tag && bytes.length === size);
  assert(same(untyped(bytes), value));
  assert(sizeOf(bytes) === size);
};

// canonical unsigned/signed widths, including the unsigned caps
check(0, U8, 2);
check(-0, F16, 3);
check(1, U8, 2);
check(-1, I8, 2);
check(127, U8, 2);
check(128, U8, 2);
check(255, U8, 2);
check(256, U16, 3);
check(32767, U16, 3);
check(32768, U16, 3);
check(65535, U16, 3);
check(65536, U32, 5);
check(2 ** 31 - 1, U32, 5);
check(2 ** 31, U32, 5);
check(2 ** 32 - 1, U32, 5);
check(2 ** 32, U64, 9);
check(-128, I8, 2);
check(-129, I16, 3);
check(-32768, I16, 3);
check(-32769, I32, 5);
check(-(2 ** 31), I32, 5);
check(-(2 ** 31) - 1, I64, 9);
check(1e300, U64, 9);

// lossless float narrowing
check(0.5, F16, 3);
check(Math.fround(0.1), F32, 5);
check(0.1, F64, 9);

// bigints within 64 bits and the wide hex escape
check(5n, BU64, 9);
check(-5n, BI64, 9);
check(2n ** 63n, BU64, 9);
check(2n ** 64n - 1n, BU64, 9);
check(-(2n ** 63n), BI64, 9);

for (const value of [2n ** 64n, 2n ** 100n, -(2n ** 64n), -(2n ** 100n)]) {
  const bytes = typed(value);
  assert(bytes && bytes[0] === (value < 0n ? GR8I : GR8U));
  assert(untyped(bytes) === value);
  assert(sizeOf(bytes) === bytes.length);
}

const max = 2n ** 1020n - 1n;
const wide = typed(max);
assert(wide[1] === 255);
assert(wide.length === 257);
assert(untyped(wide) === max);
assert(typed(2n ** 1020n) === undefined);

// non-finite and non-numeric values are not encoded
assert(typed(NaN) === undefined);
assert(typed(Infinity) === undefined);
assert(typed(-Infinity) === undefined);
assert(typed(undefined) === undefined);
assert(typed('1') === undefined);

// invalid or truncated bytes decode to undefined
assert(untyped(new Uint8Array()) === undefined);
assert(untyped(new Uint8Array([200, 1, 2])) === undefined);
assert(untyped(new Uint8Array([U8])) === undefined);
assert(untyped(new Uint8Array([U16, 1])) === undefined);
assert(untyped(new Uint8Array([U32, 1, 2])) === undefined);
assert(untyped(new Uint8Array([128, 1, 2])) === undefined);

// foreign DataView at a non-zero offset
const target = new Uint8Array(64);
const dataView = new DataView(target.buffer);
assert(typed(0.1, 'number', 8, dataView) === 9);
assert(untyped(target, 8, dataView) === 0.1);
assert(sizeOf(target, 8) === 9);
assert(typed(2n ** 100n, 'bigint', 20, dataView) === 28);
assert(untyped(target, 20, dataView) === 2n ** 100n);

// too-small targets, truncated wide entries and a narrow foreign DataView
assert(typed(0.5, 'number', 0, new DataView(new ArrayBuffer(2))) === undefined);
assert(typed(0.1, 'number', 0, new DataView(new ArrayBuffer(8))) === undefined);
assert(sizeOf(new Uint8Array([GR8U])) === 0);
assert(untyped(new Uint8Array([GR8U, 3, 49, 50])) === undefined);
assert(untyped(new Uint8Array([GR8U, 2, 49, 120])) === undefined);
assert(untyped(new Uint8Array([GR8U, 0])) === undefined);
assert(untyped(target, 8, new DataView(target.buffer, 8, 4)) === undefined);

// resizable/growable targets grow instead of returning undefined
const growable = new ArrayBuffer(2, { maxByteLength: 64 });
const growView = new DataView(growable);
assert(typed(0.5, 'number', 0, growView) === 3); // F16 probe grows during parse
assert(growable.byteLength === 3);
assert(untyped(new Uint8Array(growable), 0) === 0.5);

const f64Source = new ArrayBuffer(2, { maxByteLength: 64 });
assert(typed(0.1, 'number', 0, new DataView(f64Source)) === 9);
assert(f64Source.byteLength === 9);

const u16Source = new ArrayBuffer(2, { maxByteLength: 64 });
assert(typed(40000, 'number', 0, new DataView(u16Source)) === 3);
assert(u16Source.byteLength === 3);

const shared = new SharedArrayBuffer(2, { maxByteLength: 64 });
assert(typed(0.1, 'number', 0, new DataView(shared)) === 9);
assert(shared.byteLength === 9);
assert(untyped(new Uint8Array(shared), 0) === 0.1);

const limited = new ArrayBuffer(2, { maxByteLength: 8 });
assert(typed(0.1, 'number', 0, new DataView(limited)) === undefined);

// packed entries at offsets
const values = [42, -1, 0.5, 0.1, 5n, -5n, 2n ** 100n];
const parts = values.map((value) => typed(value));
const packed = new Uint8Array(parts.reduce((size, part) => size + part.length, 0) + 2);
let offset = 1;
for (const part of parts) {
  packed.set(part, offset);
  offset += part.length;
}
offset = 1;
for (const value of values) {
  assert(same(untyped(packed, offset), value));
  offset += sizeOf(packed, offset);
}
