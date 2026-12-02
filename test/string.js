import { split, typed, untyped, details } from '../src/string.js';
import { bytesLength } from '../src/text.js';

const assert = console.assert;

const includes = (content, word, re) => {
  for (const line of split(content, re)) {
    if (line === word) return true;
  }
  return false;
}

assert(includes('a\r\nb\nc\r\nd', 'a'));
assert(includes('a\r\nb\nc\r\nd', 'b'));
assert(includes('a\r\nb\nc\r\nd', 'c'));
assert(includes('a\r\nb\nc\r\nd', 'd'));
assert(!includes('a\r\nb\nc\r\nd', 'e'));

assert(includes('a\r\nb\nc\r\nd', 'a', /\r\n/g), 'a');
assert(!includes('a\r\nb\nc\r\nd', 'b', /\r\n/g), 'b');
assert(includes('a\r\nb\nc\r\nd', 'b\nc', /\r\n/g), 'b\nc');

// bytesLength mirrors TextEncoder without allocating the encoded bytes
assert(bytesLength('') === 0);
assert(bytesLength('hello') === 5);
assert(bytesLength('héllo') === 6);
assert(bytesLength('漢字€') === 9);
assert(bytesLength('😀') === 4);
assert(bytesLength('\uD800') === 3);

// short ASCII is copied directly with a [U8, length] prefix
const hi = typed('hi');
assert(hi[0] === 8 && hi[1] === 2 && hi[2] === 104 && hi[3] === 105);
assert(untyped(hi) === 'hi');
assert(details(hi).size === 4);

const empty = typed('');
assert(empty[0] === 8 && empty[1] === 0);
assert(untyped(empty) === '');
assert(details(empty).size === 2);

// 33+ byte short ASCII uses the slice branch instead of copyLoop
const longer = 'a'.repeat(40);
assert(untyped(typed(longer)) === longer);

const encoder = new TextEncoder;
for (const value of ['héllo', '漢字€', '😀', 'a'.repeat(300)]) {
  const bytes = typed(value);
  const info = details(bytes);
  assert(untyped(bytes) === value);
  assert(info.length === encoder.encode(value).length);
  assert(info.prefix + info.length === info.size);
  assert(info.size === bytes.length);
  assert(untyped(bytes, 0, info) === value);
}

// cursor-based decoding over packed entries
const items = ['hi', '', 'héllo', 'a'.repeat(300), '😀'];
const size = items.reduce((total, value) => total + typed(value).length, 0);
const packed = new Uint8Array(size + 5); // fallback reserve for the last entry
const dataView = new DataView(packed.buffer);
let cursor = 0;
for (const value of items) cursor += typed(value, cursor, dataView);
assert(cursor === size);
let offset = 0;
for (const value of items) {
  const info = details(packed, offset);
  assert(info && info.size > 0);
  assert(untyped(packed, offset, info) === value);
  offset += info.size;
}
assert(offset === size);

// exact-fit target for short ASCII
const exact = new Uint8Array(typed('hello').length);
const exactView = new DataView(exact.buffer);
assert(typed('hello', 0, exactView) === exact.length);
assert(untyped(exact) === 'hello');

// non-ASCII at a non-zero offset
const target = new Uint8Array(64);
assert(typed('héllo', 5, new DataView(target.buffer)) === 8);
assert(untyped(target, 5) === 'héllo');

// short ASCII grows a growable buffer to the exact size
const growable = new ArrayBuffer(2, { maxByteLength: 64 });
assert(typed('hi', 0, new DataView(growable)) === 4);
assert(growable.byteLength === 4);
assert(untyped(new Uint8Array(growable)) === 'hi');

// a growable SharedArrayBuffer follows the same short path
const shared = new SharedArrayBuffer(2, { maxByteLength: 64 });
assert(typed('hi', 0, new DataView(shared)) === 4);
assert(shared.byteLength === 4);
assert(untyped(new Uint8Array(shared)) === 'hi');

// a fixed subview over a larger buffer is widened without resizing
const large = new ArrayBuffer(64);
assert(typed('hi', 0, new DataView(large, 0, 2)) === 4);
assert(untyped(new Uint8Array(large), 0) === 'hi');

// maxByteLength too small, a fixed target too small, and fallback truncation
const limited = new ArrayBuffer(2, { maxByteLength: 3 });
assert(typed('hi', 0, new DataView(limited)) === undefined);
assert(typed('hi', 0, new DataView(new ArrayBuffer(2))) === undefined);
assert(typed('héllo', 0, new DataView(new ArrayBuffer(4))) === undefined);
assert(typed('héllo', 0, new DataView(new ArrayBuffer(6))) === undefined);

// malformed entries return undefined from both entry points
for (const value of [
  undefined,
  null,
  'abc',
  new Uint8Array(),
  new Uint8Array([200, 1, 2]),
  new Uint8Array([8, 5, 104]),
]) {
  assert(details(value) === undefined);
  assert(untyped(value) === undefined);
}
