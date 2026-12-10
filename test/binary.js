import binary from '../src/binary/index.js';
import { ARRAY, BIGINT, CUSTOM, FALSE, NULL, NUMBER, OBJECT, RECURSIVE, STRING, SYMBOL, TRUE, createContext } from '../src/binary/utils.js';
import { I8, U8, U16, U64 } from '../src/binary/number.js';
import { encode as encodeString } from '../src/binary/string.js';

const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};

const same = (a, b) => {
  if (typeof b === 'bigint') return a === b;
  if (Array.isArray(b)) {
    return Array.isArray(a) &&
      a.length === b.length &&
      a.every((value, i) => same(value, b[i]));
  }
  if (b && typeof b === 'object') {
    if (!a || typeof a !== 'object') return false;
    const keys = Object.keys(b);
    return Object.keys(a).length === keys.length &&
      keys.every(key => same(a[key], b[key]));
  }
  return Object.is(a, b);
};

const throws = (Type, fn, message) => {
  try {
    fn();
  }
  catch (thrown) {
    if (thrown.constructor !== Type)
      throw new Error(`expected ${Type.name}, got ${thrown.constructor.name}: ${thrown.message}`);
    if (message && thrown.message !== message)
      throw new Error(`expected "${message}", got "${thrown.message}"`);
    return thrown;
  }
  throw new Error(`expected ${Type.name}, no throw`);
};

const GR8U = 128 | U8;
const MAX_STRING = (2 ** 32) / 3 - 10;

const show = value => {
  if (Array.isArray(value)) return `[${value.map(show).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).map(key => `${key}:${show(value[key])}`).join(',')}}`;
  }
  if (typeof value === 'bigint') return `${value}n`;
  return String(value);
};

// fixed target, every numeric tag and boundary
{
  const codec = binary(new ArrayBuffer(1 << 16));
  const values = [
    0, -0, 1, -1, 255, 256, 65535, 65536,
    2 ** 32 - 1, 2 ** 32, -128, -129, -32768, -32769,
    -(2 ** 31), -(2 ** 31) - 1, 1e300, -1e300, 0.5,
    Math.fround(0.1), 0.1,
  ];
  for (const value of values) {
    const bytes = codec.encode(value);
    assert(same(codec.decode(bytes), value), `number ${value}`);
    assert(same(codec.decode(new Uint8Array(bytes)), value), `fresh number ${value}`);
  }

  // non-finite numbers are refused
  throws(TypeError, () => codec.encode(NaN));
  throws(TypeError, () => codec.encode(Infinity));
  throws(TypeError, () => codec.encode(-Infinity));

  // single-byte kinds and the fixed-target failure of writeKind
  for (const value of [true, false, null]) {
    const bytes = codec.encode(value);
    assert(same(codec.decode(bytes), value), `single byte ${value}`);
  }
  throws(RangeError, () => binary(new ArrayBuffer(0)).encode(true));

  // fixed buffers fail when a number cannot fit
  throws(RangeError, () => binary(new ArrayBuffer(2)).encode(256));
  throws(RangeError, () => binary(new ArrayBuffer(2)).encode(-0));
  throws(RangeError, () => binary(new ArrayBuffer(3)).encode(Math.fround(0.1)));

  // growable targets fail when maxByteLength cannot accommodate the entry
  throws(RangeError, () => binary(new ArrayBuffer(2, { maxByteLength: 3 })).encode(0.1));

  // truncated and invalid number entries
  throws(RangeError, () => codec.decode(new Uint8Array([NUMBER])));
  throws(RangeError, () => codec.decode(new Uint8Array([NUMBER, U16])));
  throws(RangeError, () => codec.decode(new Uint8Array([NUMBER, U16, 1])));
  throws(TypeError, () => codec.decode(new Uint8Array([NUMBER, 200])));
}

// bigint widths, wide hex, malformed and truncated entries
{
  const codec = binary(new ArrayBuffer(1 << 16));
  const values = [
    5n, -5n, 2n ** 63n, -(2n ** 63n), 2n ** 64n - 1n,
    2n ** 64n, 2n ** 100n, -(2n ** 100n),
    2n ** 1016n - 1n, -(2n ** 1016n - 1n),
  ];
  for (const value of values) {
    const bytes = codec.encode(value);
    assert(same(codec.decode(bytes), value), `bigint ${value}`);
    assert(same(codec.decode(new Uint8Array(bytes)), value), `fresh bigint ${value}`);
  }

  // 256 hex chars no longer fit the one-byte wide length
  throws(RangeError, () => codec.encode(2n ** 1020n));
  throws(RangeError, () => binary(new ArrayBuffer(4)).encode(5n));
  throws(RangeError, () => codec.decode(new Uint8Array([BIGINT])));
  throws(RangeError, () => codec.decode(new Uint8Array([BIGINT, U64])));
  throws(TypeError, () => codec.decode(new Uint8Array([BIGINT, 200])));
  throws(RangeError, () => codec.decode(new Uint8Array([BIGINT, GR8U, 0])));
  throws(RangeError, () => codec.decode(new Uint8Array([BIGINT, GR8U, 1])));
  throws(SyntaxError, () => codec.decode(new Uint8Array([BIGINT, GR8U, 1, 122])));
}

// symbols: well-known, global, unique, anonymous, keys and recursion
{
  const codec = binary(new ArrayBuffer(2, { maxByteLength: 1 << 16 }));
  const wellKnown = Symbol.iterator;
  const global = Symbol.for('global-symbol');
  const unique = Symbol('unique-symbol');
  const anonymous = Symbol();
  const longUnique = Symbol('x'.repeat(100));

  for (const value of [wellKnown, global, unique, anonymous, longUnique]) {
    const bytes = codec.encode(value);
    assert(bytes[0] === SYMBOL, `symbol kind ${String(value)}`);
    const decoded = codec.decode(bytes);
    const fresh = codec.decode(new Uint8Array(bytes));
    if (value === wellKnown || value === global) {
      assert(decoded === value, `symbol identity ${String(value)}`);
      assert(fresh === value, `fresh symbol identity ${String(value)}`);
    }
    else {
      assert(decoded.description === value.description, `symbol description ${String(value)}`);
      assert(fresh.description === value.description, `fresh symbol description ${String(value)}`);
    }
  }

  // invalid symbol representations fail loudly
  const symbolEntry = name => {
    const bytes = new Uint8Array(3 + name.length);
    bytes[0] = SYMBOL;
    bytes[1] = U8;
    bytes[2] = name.length;
    for (let i = 0; i < name.length; i++) bytes[3 + i] = name.charCodeAt(i);
    return bytes;
  };
  throws(TypeError, () => codec.decode(symbolEntry('@nope')));
  throws(TypeError, () => codec.decode(symbolEntry('?extra')));
  throws(TypeError, () => codec.decode(symbolEntry('')));
  throws(TypeError, () => codec.decode(symbolEntry('x')));

  // repeated symbols preserve identity within one payload
  const repeated = codec.decode(codec.encode([
    unique, unique, global, global, wellKnown, wellKnown,
  ]));
  assert(repeated[0] === repeated[1], 'unique symbol repeat');
  assert(repeated[2] === repeated[3] && repeated[2] === global, 'global symbol repeat');
  assert(repeated[4] === repeated[5] && repeated[4] === wellKnown, 'well-known symbol repeat');

  // symbol keys, global identity and nested symbols
  const key = Symbol('key');
  const globalKey = Symbol.for('global-key');
  const decoded = codec.decode(codec.encode({ [key]: 1, [globalKey]: 2, nested: [unique] }));
  const decodedKeys = Object.getOwnPropertySymbols(decoded);
  assert(decodedKeys.length === 2, 'symbol key count');
  assert(decoded[globalKey] === 2, 'global symbol key identity');
  const uniqueKey = decodedKeys.find(value => value !== globalKey);
  assert(decoded[uniqueKey] === 1, 'unique symbol key value');
  assert(decoded.nested[0].description === unique.description, 'nested symbol');

  // repeated symbol keys across objects reuse the decoded symbol
  const sharedKey = Symbol('shared');
  const keyed = codec.decode(codec.encode([{ [sharedKey]: 1 }, { [sharedKey]: 2 }]));
  const [firstKey] = Object.getOwnPropertySymbols(keyed[0]);
  const [secondKey] = Object.getOwnPropertySymbols(keyed[1]);
  assert(firstKey === secondKey, 'repeated symbol key identity');

  // recursive symbol key that has not been decoded before (cache miss)
  const symbolBytes = codec.encode(Symbol.iterator);
  const late = new Uint8Array(9 + symbolBytes.length);
  late.set([OBJECT, NUMBER, U8, 1, RECURSIVE, NUMBER, U8, 9, NULL], 0);
  late.set(symbolBytes, 9);
  const lateObject = codec.decode(late);
  assert(Object.getOwnPropertySymbols(lateObject)[0] === Symbol.iterator, 'late symbol key');
}

// custom types: Date is built in, additional types come from register()
{
  const codec = binary(new ArrayBuffer(2, { maxByteLength: 1 << 20 }));
  const date = new Date('2026-12-11T12:34:56.000Z');

  const decoded = codec.decode(codec.encode({
    date,
    list: [date, date],
    nested: { when: date },
  }));
  assert(decoded.date instanceof Date, 'Date instance');
  assert(decoded.date.toISOString() === date.toISOString(), 'Date value');
  assert(decoded.list[0] === decoded.list[1], 'repeated Date identity');
  assert(decoded.list[0] instanceof Date, 'nested Date instance');
  assert(decoded.nested.when.toISOString() === date.toISOString(), 'deep Date');

  const top = codec.decode(codec.encode(date));
  assert(top instanceof Date, 'top-level Date instance');

  class Point {
    constructor(x, y) {
      this.x = x;
      this.y = y;
    }
  }

  assert(codec.register([
    ['Point', {
      is: value => value instanceof Point,
      to: value => [value.x, value.y],
      from: ([x, y]) => new Point(x, y),
    }],
  ]) === codec, 'register returns codec');

  const point = new Point(3, 4);
  const points = codec.decode(codec.encode([point, point]));
  assert(points[0] instanceof Point, 'custom instance');
  assert(points[0].x === 3 && points[0].y === 4, 'custom values');
  assert(points[0] === points[1], 'repeated custom identity');

  // malformed or unknown custom entries
  throws(TypeError, () => codec.register([
    ['Date', { is: () => false, to: () => null, from: () => null }],
  ]), 'Duplicated custom type "Date"');
  for (const entry of [
    null,
    {},
    { is: () => false },
    { is: () => false, to: () => null },
  ]) {
    let threw = false;
    try { codec.register([['Bad', entry]]); }
    catch (error) { threw = error.constructor === TypeError; }
    assert(threw, 'invalid custom entry');
  }

  throws(
    RangeError,
    () => codec.decode(new Uint8Array([
      CUSTOM, STRING, U8, 4, 78, 111, 112, 101, NULL,
    ])),
    'Invalid custom type at byte 1',
  );
  throws(
    RangeError,
    () => codec.decode(new Uint8Array([CUSTOM, NUMBER, U8, 1, NULL])),
    'Invalid custom type at byte 1',
  );
}

// shared extras can be registered on every codec bound to the same buffer
{
  class Box {
    constructor(value) {
      this.value = value;
    }
  }

  const sharedExtras = [
    ['Box', {
      is: value => value instanceof Box,
      to: value => value.value,
      from: value => new Box(value),
    }],
  ];

  const buffer = new ArrayBuffer(2, { maxByteLength: 1 << 20 });
  const writer = binary(buffer).register(sharedExtras);
  const reader = binary(buffer).register(sharedExtras);

  const box = new Box('shared extras');
  const decoded = reader.decode(writer.encode(box));
  assert(decoded instanceof Box, 'shared extras instance');
  assert(decoded.value === 'shared extras', 'shared extras value');

  const date = new Date('2026-12-11T12:34:56.000Z');
  assert(reader.decode(writer.encode(date)) instanceof Date, 'default extras retained');
}

// strings: fast ASCII, non-ASCII fallback, all prefix widths, move/no-move
{
  const codec = binary(new ArrayBuffer(2, { maxByteLength: 1 << 20 }));
  const values = [
    '', 'hi', 'é', '😀',
    'a'.repeat(61), 'a'.repeat(62), 'a'.repeat(100), 'é'.repeat(100),
    'a'.repeat(255), 'a'.repeat(256), 'a'.repeat(300),
    'a'.repeat(3000), 'é'.repeat(3000),
    'a'.repeat(65535), 'a'.repeat(65536),
  ];
  for (const value of values) {
    const bytes = codec.encode(value);
    assert(same(codec.decode(bytes), value), `string ${value.length}`);
    assert(same(codec.decode(new Uint8Array(bytes)), value), `fresh string ${value.length}`);
  }

  // fixed targets too small for the fast and general paths
  throws(RangeError, () => binary(new ArrayBuffer(4)).encode('hi'));
  throws(RangeError, () => binary(new ArrayBuffer(4)).encode('é'));
  throws(RangeError, () => binary(new ArrayBuffer(100)).encode('a'.repeat(100)));

  // impossible string lengths are rejected before allocation
  const context = createContext(new ArrayBuffer(64), 0);
  throws(RangeError, () => encodeString(context, { length: MAX_STRING + 1 }));

  // malformed/truncated string entries
  throws(RangeError, () => codec.decode(new Uint8Array([STRING])));
  throws(RangeError, () => codec.decode(new Uint8Array([STRING, I8, 0])));
  throws(RangeError, () => codec.decode(new Uint8Array([STRING, U8, 2, 97])));
}

// arrays, objects, recursion, normalization, malformed buffers
{
  const codec = binary(new ArrayBuffer(2, { maxByteLength: 1 << 20 }));
  const values = [
    ['a', 'b', 'a'],
    [['a'], 'a', ['b', 'a']],
    [1, 'a', true, null, 2n, 0.5],
    [],
    {},
    { a: 1 },
    { a: 1, b: 'x', c: true, d: null },
    { nested: { a: [1, 2, 3], b: 'x' }, arr: ['a', 'b', 'a'] },
    [{ a: 1 }, { a: 2 }],
    { 1: 'one', 2: 'two' },
    { 'é': 'héllo', '😀': 'emoji' },
  ];
  for (const value of values) {
    const bytes = codec.encode(value);
    assert(same(codec.decode(bytes), value), `structure ${show(value)}`);
    assert(same(codec.decode(new Uint8Array(bytes)), value), `fresh structure ${show(value)}`);
  }

  // undefined and holes normalize to null
  assert(same(
    codec.decode(codec.encode({ a: undefined, b: [undefined, 'x'] })),
    { a: null, b: [null, 'x'] },
  ));
  assert(same(
    codec.decode(codec.encode([undefined, 'a', , 'b'])),
    [null, 'a', null, 'b'],
  ));
  throws(TypeError, () => codec.encode(undefined));

  // repeated references preserve identity
  const innerObject = { x: 1 };
  const objectRefs = codec.decode(codec.encode({ a: innerObject, b: innerObject }));
  assert(objectRefs.a === objectRefs.b, 'object identity');

  const innerArray = ['a'];
  const arrayRefs = codec.decode(codec.encode([innerArray, innerArray]));
  assert(arrayRefs[0] === arrayRefs[1], 'array identity');

  // cycles survive
  const selfObject = {};
  selfObject.self = selfObject;
  const objectCycle = codec.decode(codec.encode(selfObject));
  assert(objectCycle.self === objectCycle, 'object cycle');

  const selfArray = [];
  selfArray.push(selfArray);
  const arrayCycle = codec.decode(codec.encode(selfArray));
  assert(arrayCycle[0] === arrayCycle, 'array cycle');

  const mixed = {};
  const mixedArray = [mixed];
  mixed.array = mixedArray;
  const mixedCycle = codec.decode(codec.encode(mixed));
  assert(mixedCycle.array[0] === mixedCycle, 'mixed cycle');

  // __proto__ own key is data, never prototype pollution
  const proto = JSON.parse('{"__proto__":{"polluted":true},"safe":1}');
  const decodedProto = codec.decode(codec.encode(proto));
  assert(Object.prototype.polluted === undefined, 'prototype pollution');
  assert(Object.hasOwn(decodedProto, '__proto__'), 'own __proto__');
  assert(decodedProto.__proto__.polluted === true, '__proto__ value');
  assert(decodedProto.safe === 1, 'normal object value');
  assert(Object.getPrototypeOf(decodedProto) === Object.prototype, 'normal prototype');

  // central invalid-length/key/offset messages
  throws(RangeError, () => codec.decode(new Uint8Array([ARRAY, NUMBER, I8, 0])), 'Invalid array length at byte 1');
  throws(RangeError, () => codec.decode(new Uint8Array([OBJECT, NUMBER, I8, 0])), 'Invalid object size at byte 1');
  throws(RangeError, () => codec.decode(new Uint8Array([OBJECT, NUMBER, U8, 1, FALSE])), 'Invalid object key at byte 4');
  throws(RangeError, () => codec.decode(new Uint8Array([OBJECT, NUMBER, U8, 1, NUMBER, U8, 1])), 'Invalid object key at byte 4');
  throws(RangeError, () => codec.decode(new Uint8Array([OBJECT, NUMBER, U8, 1, RECURSIVE, NUMBER, U8, 5])), 'Invalid object key at byte 5');
  throws(RangeError, () => codec.decode(new Uint8Array([RECURSIVE, NUMBER, U8, 0])), 'Invalid recursive offset at byte 1');
  throws(RangeError, () => codec.decode(new Uint8Array([RECURSIVE, NUMBER, U8, 4, NUMBER, U8, 1])), 'Invalid recursive offset at byte 1');
  throws(TypeError, () => codec.decode(new Uint8Array([200])));

  // recursive object key that has not been decoded before (cache miss path)
  const lateKey = codec.decode(new Uint8Array([
    OBJECT, NUMBER, U8, 1,
    RECURSIVE, NUMBER, U8, 9,
    NULL,
    STRING, U8, 1, 97,
  ]));
  assert(same(lateKey, { a: null }), 'late recursive key');

  // top-level recursive value (creates the cache and follows the target)
  assert(codec.decode(new Uint8Array([
    RECURSIVE, NUMBER, U8, 4,
    STRING, U8, 1, 97,
  ])) === 'a');

  // truncated structures
  throws(TypeError, () => codec.decode(new Uint8Array([ARRAY, NUMBER, U8, 1])));
  throws(TypeError, () => codec.decode(new Uint8Array([OBJECT, NUMBER, U8, 1, STRING, U8, 1, 97])));
}

// resizable and growable buffers, including maxByteLength failures
{
  const resizable = new ArrayBuffer(2, { maxByteLength: 1 << 16 });
  const resizableCodec = binary(resizable);
  assert(resizableCodec.decode(resizableCodec.encode('héllo')) === 'héllo');
  assert(resizable.byteLength > 2, 'resizable grew');

  const shared = new SharedArrayBuffer(2, { maxByteLength: 1 << 16 });
  const sharedCodec = binary(shared);
  assert(sharedCodec.decode(sharedCodec.encode(2n ** 100n)) === 2n ** 100n);
  assert(shared.byteLength > 2, 'shared grew');

  throws(RangeError, () => binary(new ArrayBuffer(2, { maxByteLength: 3 })).encode('héllo'));
  throws(RangeError, () => binary(new SharedArrayBuffer(2, { maxByteLength: 3 })).encode('héllo'));
}

console.log('binary tests passed');
