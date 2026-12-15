import { runInNewContext } from 'node:vm';
import binary from '../src/binary/index.js';
import extras, {
  blob as blobCustom,
  domMatrix as domMatrixCustom,
  domMatrixReadOnly as domMatrixReadOnlyCustom,
  domPoint as domPointCustom,
  domPointReadOnly as domPointReadOnlyCustom,
  domQuad as domQuadCustom,
  domRect as domRectCustom,
  domRectReadOnly as domRectReadOnlyCustom,
  file as fileCustom,
  fileList as fileListCustom,
  imageData as imageDataCustom,
  map as mapCustom,
  regexp as regexpCustom,
  set as setCustom,
} from '../src/binary/extras.js';
import { ASCII, ARRAY, ASYNC, BIGINT, BUFFER, CUSTOM, DATE, ERROR, FALSE, NULL, NUMBER, OBJECT, RECURSIVE, STRING, SYMBOL, TRUE, VIEW, createContext, writeKind } from '../src/binary/utils.js';
import { viewIds, viewTypes } from '../src/binary/view.js';
import { I8, U8, U16, U64, encode as encodeNumber } from '../src/binary/number.js';
import { decode as decodeString, encode as encodeString } from '../src/binary/string.js';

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

// bigint widths, packed wide bytes, malformed and truncated entries
{
  const codec = binary(new ArrayBuffer(1 << 16));
  const values = [
    5n, -5n, 2n ** 63n, -(2n ** 63n), 2n ** 64n - 1n,
    2n ** 64n, 2n ** 100n, -(2n ** 100n),
    2n ** 1016n - 1n, -(2n ** 1016n - 1n),
    2n ** 4096n + 12345n, -(2n ** 4096n + 12345n),
  ];
  for (const value of values) {
    const bytes = codec.encode(value);
    assert(same(codec.decode(bytes), value), `bigint ${value}`);
    assert(same(codec.decode(new Uint8Array(bytes)), value), `fresh bigint ${value}`);
  }

  // packed raw bytes are about half the old ASCII hex payload
  assert(codec.encode(2n ** 100n).byteLength === 18, 'packed wide bigint size');

  // wide raw bytes use a number length, so there is no one-byte size cap
  const huge = 2n ** (2n ** 19n) + 1n;
  const hugeCodec = binary(new ArrayBuffer(2, { maxByteLength: 1 << 21 }));
  assert(hugeCodec.decode(hugeCodec.encode(huge)) === huge, 'huge bigint');

  throws(RangeError, () => binary(new ArrayBuffer(4)).encode(5n));
  throws(RangeError, () => codec.decode(new Uint8Array([BIGINT])));
  throws(RangeError, () => codec.decode(new Uint8Array([BIGINT, U64])));
  throws(TypeError, () => codec.decode(new Uint8Array([BIGINT, 200])));
  throws(RangeError, () => codec.decode(new Uint8Array([BIGINT, GR8U, 0])));
  throws(RangeError, () => codec.decode(new Uint8Array([BIGINT, GR8U, 1])));
  throws(RangeError, () => codec.decode(new Uint8Array([BIGINT, GR8U, NUMBER, U8, 0])));
  throws(RangeError, () => codec.decode(new Uint8Array([BIGINT, GR8U, NUMBER, U8, 2, 1])));
  throws(RangeError, () => codec.decode(new Uint8Array([BIGINT, GR8U, NUMBER, I8, 0])));
  throws(RangeError, () => codec.decode(new Uint8Array([BIGINT, GR8U, NULL])));

  // raw bytes decode directly from shared/resizable buffers
  if (typeof SharedArrayBuffer === 'function') {
    const shared = binary(new SharedArrayBuffer(2, { maxByteLength: 1 << 16 }));
    assert(shared.decode(shared.encode(2n ** 100n)) === 2n ** 100n, 'wide bigint SharedArrayBuffer');
  }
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
    if (value === wellKnown) {
      assert(bytes[1] === U8 && bytes[2] === 9, 'short symbol encoding');
    }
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
  const late = new Uint8Array(7 + symbolBytes.length);
  late.set([OBJECT, U8, 1, RECURSIVE, U8, 7, NULL], 0);
  late.set(symbolBytes, 7);
  const lateObject = codec.decode(late);
  assert(Object.getOwnPropertySymbols(lateObject)[0] === Symbol.iterator, 'late symbol key');
}

// custom types: Date is native, additional types come from register()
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
    ['Point', { is: () => false, to: () => null, from: () => null }],
  ]), 'Duplicated custom type "Point"');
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

  // custom names are non-empty strings, since they are written as STRING keys
  for (const name of ['', 1, null, Symbol('name')]) {
    let threw = false;
    try {
      codec.register([[name, { is: () => false, to: () => null, from: () => null }]]);
    }
    catch (error) { threw = error.constructor === TypeError; }
    assert(threw, 'invalid custom name');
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

  // registered customs take precedence over arrays and native types
  class ExtendedArray extends Array {}
  class ExtendedDate extends Date {}
  const extendedCodec = binary(new ArrayBuffer(2, { maxByteLength: 1 << 20 }))
    .register([
      ['ExtendedArray', {
        is: value => value instanceof ExtendedArray,
        to: value => [...value],
        from: value => new ExtendedArray(...value),
      }],
      ['ExtendedDate', {
        is: value => value instanceof ExtendedDate,
        to: value => value.getTime(),
        from: value => new ExtendedDate(value),
      }],
    ]);
  const decodedArray = extendedCodec.decode(
    extendedCodec.encode(new ExtendedArray(1, 2, 3))
  );
  assert(decodedArray instanceof ExtendedArray, 'custom Array subclass instance');
  assert(same([...decodedArray], [1, 2, 3]), 'custom Array subclass values');
  const decodedDate = extendedCodec.decode(
    extendedCodec.encode(new ExtendedDate(1234))
  );
  assert(decodedDate instanceof ExtendedDate, 'custom Date subclass instance');
  assert(decodedDate.getTime() === 1234, 'custom Date subclass time');
}

// native Date: milliseconds, boundaries and malformed entries
{
  const codec = binary(new ArrayBuffer(1 << 10));
  const values = [
    new Date(0),
    new Date('2026-12-12T00:00:00.000Z'),
    new Date(-1),
    new Date(8.64e15),
    new Date(-8.64e15),
  ];
  for (const date of values) {
    const decoded = codec.decode(codec.encode(date));
    assert(decoded instanceof Date, 'native Date instance');
    assert(decoded.getTime() === date.getTime(), 'native Date time');
  }

  const date = values[1];
  const repeated = codec.decode(codec.encode([date, date]));
  assert(repeated[0] === repeated[1], 'repeated native Date identity');

  throws(TypeError, () => codec.encode(new Date(NaN)));
  throws(RangeError, () => codec.decode(new Uint8Array([DATE])));
  throws(RangeError, () => codec.decode(new Uint8Array([DATE, U8])));

  // an explicit Date tag stays native
  class TaggedDate extends Date {
    get [Symbol.toStringTag]() { return 'Date'; }
  }
  const tagged = new TaggedDate(0);
  const decodedTagged = codec.decode(codec.encode(tagged));
  assert(decodedTagged instanceof Date && decodedTagged.getTime() === 0, 'explicit Date tag');

  // an extended Date tag falls back to the registry
  class CustomDate extends Date {
    get [Symbol.toStringTag]() { return 'CustomDate'; }
  }
  const customDate = new CustomDate(1234);
  const dateCodec = binary(new ArrayBuffer(1 << 10)).register([
    ['CustomDate', {
      is: value => value instanceof CustomDate,
      to: value => value.getTime(),
      from: value => new CustomDate(/** @type {number} */(value)),
    }],
  ]);
  const decodedCustomDate = dateCodec.decode(dateCodec.encode(customDate));
  assert(decodedCustomDate instanceof CustomDate, 'extended Date instance');
  assert(decodedCustomDate.getTime() === 1234, 'extended Date time');
}

// native Error types, details and malformed entries
{
  const codec = binary(new ArrayBuffer(2, { maxByteLength: 1 << 20 }));

  for (const ErrorType of [
    Error, EvalError, RangeError, ReferenceError, SyntaxError, TypeError, URIError,
  ]) {
    const error = new ErrorType(`error ${ErrorType.name}`);
    const decoded = codec.decode(codec.encode(error));
    assert(decoded instanceof ErrorType, `native ${ErrorType.name}`);
    assert(decoded.message === error.message, `${ErrorType.name} message`);
    assert(decoded.stack === error.stack, `${ErrorType.name} stack`);
  }

  const cause = new RangeError('cause');
  const typeError = new TypeError('boom');
  typeError.cause = cause;
  const decodedError = codec.decode(codec.encode(typeError));
  assert(decodedError instanceof TypeError, 'Error subclass instance');
  assert(decodedError.cause instanceof RangeError, 'Error cause');
  assert(decodedError.cause.message === 'cause', 'Error cause message');
  const repeatedError = codec.decode(codec.encode([typeError, typeError]));
  assert(repeatedError[0] === repeatedError[1], 'repeated Error identity');

  const namedError = new Error('plain');
  namedError.name = 'CustomName';
  namedError.stack = undefined;
  const decodedNamed = codec.decode(codec.encode(namedError));
  assert(decodedNamed instanceof Error, 'named Error instance');
  assert(decodedNamed.name === 'CustomName', 'named Error name');
  assert(decodedNamed.cause === undefined, 'missing Error cause');

  class CustomError extends Error {}
  const decodedCustom = codec.decode(codec.encode(new CustomError('custom')));
  assert(decodedCustom instanceof Error && !(decodedCustom instanceof CustomError), 'custom Error fallback');

  class TaggedError extends Error {
    get [Symbol.toStringTag]() {
      return 'TaggedError';
    }
  }
  const taggedCodec = binary(new ArrayBuffer(2, { maxByteLength: 1 << 20 }))
    .register([['TaggedError', {
      is: value => value instanceof TaggedError,
      to: value => value.message,
      from: message => {
        const error = new TaggedError(/** @type {string} */(message));
        error.name = 'TaggedError';
        return error;
      },
    }]]);
  const decodedTagged = taggedCodec.decode(taggedCodec.encode(new TaggedError('tagged')));
  assert(decodedTagged instanceof TaggedError, 'tagged Error instance');
  assert(decodedTagged.name === 'TaggedError', 'tagged Error name');

  const aggregate = new AggregateError([new TypeError('inner'), 42], 'aggregate');
  const decodedAggregate = codec.decode(codec.encode(aggregate));
  assert(decodedAggregate instanceof AggregateError, 'AggregateError instance');
  assert(decodedAggregate.message === 'aggregate', 'AggregateError message');
  assert(decodedAggregate.errors.length === 2, 'AggregateError errors length');
  assert(decodedAggregate.errors[0] instanceof TypeError, 'AggregateError nested Error');
  assert(decodedAggregate.errors[1] === 42, 'AggregateError value');

  const domError = new DOMException('dom', 'DataError');
  const decodedDomError = codec.decode(codec.encode(domError));
  assert(decodedDomError instanceof DOMException, 'DOMException instance');
  assert(decodedDomError.name === 'DataError', 'DOMException name');
  assert(decodedDomError.message === 'dom', 'DOMException message');

  const asyncError = new Error('async');
  asyncError.cause = new Blob(['cause'], { type: 'text/plain' });
  const asyncCodec = binary(new ArrayBuffer(2, { maxByteLength: 1 << 20 }))
    .register([blobCustom]);
  const decodedAsyncError = asyncCodec.decode(await asyncCodec.encode(asyncError));
  assert(decodedAsyncError.cause instanceof Blob, 'async Error cause');
  assert(await decodedAsyncError.cause.text() === 'cause', 'async Error cause value');

  // malformed error entries
  throws(RangeError, () => codec.decode(new Uint8Array([ERROR])));
  throws(RangeError, () => codec.decode(new Uint8Array([ERROR, 255, NULL, NULL, NULL])));
  throws(RangeError, () => codec.decode(new Uint8Array([ERROR, 0, NULL, NULL, NULL])));
  throws(RangeError, () => codec.decode(new Uint8Array([
    ERROR, 0, ASCII, 1, 97, NULL, NULL,
  ])));
  throws(RangeError, () => codec.decode(new Uint8Array([
    ERROR, 0, ASCII, 1, 97, ASCII, 1, 98, NUMBER, U8, 1,
  ])));
  const badAggregate = createContext(new ArrayBuffer(64), 0);
  writeKind(badAggregate, ERROR);
  writeKind(badAggregate, 7);
  encodeString(badAggregate, 'AggregateError');
  encodeString(badAggregate, 'bad');
  writeKind(badAggregate, NULL);
  writeKind(badAggregate, NULL);
  writeKind(badAggregate, NULL);
  throws(RangeError, () => codec.decode(badAggregate.view.slice(0, badAggregate.index)));
}

// binary/extras: built-in Map and Set custom types
{
  const codec = binary(new ArrayBuffer(2, { maxByteLength: 1 << 20 }));
  assert(codec.register(extras) === codec, 'extras register returns codec');
  assert(extras.length === 5, 'extras entries');
  assert(
    extras[0] === mapCustom && mapCustom[0] === 'Map' &&
    extras[1] === setCustom && setCustom[0] === 'Set' &&
    extras[2] === fileCustom && fileCustom[0] === 'File' &&
    extras[3] === blobCustom && blobCustom[0] === 'Blob' &&
    extras[4] === regexpCustom && regexpCustom[0] === 'RegExp',
    'extras named exports',
  );

  const map = new Map([['a', 1], ['b', 2]]);
  const set = new Set(['x', 'y']);

  // selecting named extras keeps encode synchronous
  const syncCodec = binary(new ArrayBuffer(2, { maxByteLength: 1 << 20 }))
    .register([mapCustom, setCustom]);
  const syncBytes = syncCodec.encode([map, set]);
  assert(syncBytes instanceof Uint8Array, 'Map and Set encode synchronously');
  assert(syncCodec.decode(syncBytes)[0] instanceof Map, 'named Map extra');

  const decoded = codec.decode(codec.encode({ map, set }));
  assert(decoded.map instanceof Map, 'Map instance');
  assert(decoded.map.size === 2, 'Map size');
  assert(decoded.map.get('a') === 1, 'Map value a');
  assert(decoded.map.get('b') === 2, 'Map value b');
  assert(decoded.set instanceof Set, 'Set instance');
  assert(decoded.set.size === 2, 'Set size');
  assert(decoded.set.has('x') && decoded.set.has('y'), 'Set values');

  // top-level and empty collections
  const emptyMap = codec.decode(codec.encode(new Map));
  assert(emptyMap instanceof Map && emptyMap.size === 0, 'empty Map');
  const emptySet = codec.decode(codec.encode(new Set));
  assert(emptySet instanceof Set && emptySet.size === 0, 'empty Set');

  // repeated references preserve identity
  const repeated = codec.decode(codec.encode([map, map, set, set]));
  assert(repeated[0] === repeated[1], 'repeated Map identity');
  assert(repeated[2] === repeated[3], 'repeated Set identity');
  assert(repeated[0] instanceof Map, 'repeated Map instance');
  assert(repeated[2] instanceof Set, 'repeated Set instance');

  // non-string keys and values, including a Set inside a Map
  const key = { id: 1 };
  const complex = new Map([[key, [1, 2]], ['x', new Set([3, 4])]]);
  const decodedComplex = codec.decode(codec.encode(complex));
  const [decodedKey] = decodedComplex.keys();
  assert(decodedComplex instanceof Map, 'complex Map instance');
  assert(decodedKey.id === 1, 'Map object key');
  assert(same(decodedComplex.get(decodedKey), [1, 2]), 'Map object value');
  assert(decodedComplex.get('x') instanceof Set, 'Map Set value');
  assert(same([...decodedComplex.get('x')], [3, 4]), 'Map Set values');

  // Date is native even with extras registered
  const date = new Date('2026-12-12T00:00:00.000Z');
  assert(codec.decode(codec.encode(date)) instanceof Date, 'native Date with extras');

  // RegExp source, flags and lastIndex survive extras registration
  const regexp = /ab+c/gi;
  regexp.lastIndex = 3;
  const regexpCodec = binary(new ArrayBuffer(2, { maxByteLength: 1 << 20 }))
    .register([regexpCustom]);
  const decodedRegExp = regexpCodec.decode(regexpCodec.encode(regexp));
  assert(decodedRegExp instanceof RegExp, 'RegExp instance');
  assert(decodedRegExp.source === 'ab+c', 'RegExp source');
  assert(decodedRegExp.flags === 'gi', 'RegExp flags');
  assert(decodedRegExp.lastIndex === 3, 'RegExp lastIndex');
  const repeatedRegExp = regexpCodec.decode(regexpCodec.encode([regexp, regexp]));
  assert(repeatedRegExp[0] === repeatedRegExp[1], 'repeated RegExp identity');

  // without registration Map, Set and RegExp are plain objects
  const bare = binary(new ArrayBuffer(2, { maxByteLength: 1 << 20 }));
  assert(!(bare.decode(bare.encode(map)) instanceof Map), 'Map requires extras');
  assert(!(bare.decode(bare.encode(set)) instanceof Set), 'Set requires extras');
  assert(!(bare.decode(bare.encode(regexp)) instanceof RegExp), 'RegExp requires extras');
}

// web-only extras degrade to shared no-op entries when unavailable
{
  const webExports = [
    imageDataCustom,
    domMatrixCustom,
    domMatrixReadOnlyCustom,
    domPointCustom,
    domPointReadOnlyCustom,
    domRectCustom,
    domRectReadOnlyCustom,
    domQuadCustom,
    fileListCustom,
  ];
  for (const entry of webExports) {
    const name = entry[0];
    if (typeof globalThis[name] === 'function') continue;
    assert(entry[1].is === imageDataCustom[1].is, `${name} shared is`);
    assert(entry[1].to === entry[1].from, `${name} shared noop`);
    assert(entry[1].is({}) === false, `${name} never matches`);
    assert(entry[1].to() === undefined, `${name} noop to`);
    assert(entry[1].from() === undefined, `${name} noop from`);
  }
}

// async extras: Blob resolves before encode settles
{
  const [, blobEntry] = blobCustom;
  const blob = new Blob(['hello'], { type: 'text/plain' });

  assert(blobEntry.is(blob), 'Blob is');
  const intermediate = await blobEntry.to(blob);
  assert(intermediate[0] instanceof ArrayBuffer, 'Blob bytes');
  assert(intermediate[1] === 'text/plain', 'Blob type');
  const revived = blobEntry.from(intermediate);
  assert(revived instanceof Blob, 'Blob from instance');
  assert(await revived.text() === 'hello', 'Blob from text');

  const codec = binary(new ArrayBuffer(2, { maxByteLength: 1 << 20 })).register(extras);
  const pending = codec.encode(blob);
  assert(pending instanceof Promise, 'async encode returns Promise');
  throws(TypeError, () => codec.encode(0), 'Encode already in progress');
  const bytes = await pending;
  assert(bytes[0] === CUSTOM, 'async custom root');
  assert(bytes.includes(ASYNC), 'async kind');

  // the resolved [buffer, type] intermediate follows the 10-byte root:
  // [CUSTOM][ASCII 4 "Blob"][ASYNC][U8 0]
  const payload = binary(new ArrayBuffer(1 << 10)).decode(bytes.subarray(10));
  assert(Array.isArray(payload), 'async intermediate array');
  assert(payload[0] instanceof ArrayBuffer, 'async intermediate buffer');
  assert(payload[1] === 'text/plain', 'async intermediate type');
  assert(new TextDecoder().decode(payload[0]) === 'hello', 'async intermediate bytes');

  // a synchronous failure after an async entry was queued clears the queue
  throws(TypeError, () => codec.encode([blob, Infinity]));
  assert(codec.encode(1) instanceof Uint8Array, 'encode recovers after sync failure');
}

// async extras: File preserves name, type, lastModified and identity
{
  const [, fileEntry] = fileCustom;
  const file = new File(['hello'], 'greeting.txt', {
    type: 'text/plain',
    lastModified: 123456789,
  });
  assert(fileEntry.is(file), 'File is');
  const codec = binary(new ArrayBuffer(2, { maxByteLength: 1 << 20 })).register(extras);
  const decoded = codec.decode(await codec.encode(file));
  assert(decoded instanceof File, 'File instance');
  assert(decoded.name === 'greeting.txt', 'File name');
  assert(decoded.type === 'text/plain', 'File type');
  assert(decoded.lastModified === 123456789, 'File lastModified');
  assert(await decoded.text() === 'hello', 'File bytes');
  const repeated = codec.decode(await codec.encode([file, file]));
  assert(repeated[0] === repeated[1], 'repeated File identity');
}

// async encode failures reject and clear pending work
{
  class AsyncA {
    constructor(value) {
      this.value = value;
    }
  }

  class AsyncB {
    constructor(value) {
      this.value = value;
    }
  }

  const codec = binary(new ArrayBuffer(2, { maxByteLength: 1 << 20 })).register([
    ['AsyncA', {
      is: value => value instanceof AsyncA,
      to: value => Promise.resolve(value.value),
      from: value => new AsyncA(value),
    }],
    ['AsyncB', {
      is: value => value instanceof AsyncB,
      to: value => Promise.resolve(value.value),
      from: value => new AsyncB(value),
    }],
  ]);

  // a write failure while the next async entry is queued cleans the queue
  let wrote = false;
  try { await codec.encode(new AsyncA([new AsyncB('b'), Infinity])); }
  catch (error) { wrote = error instanceof TypeError; }
  assert(wrote, 'async write failure');
  assert(codec.encode(2) instanceof Uint8Array, 'encode recovers after async failure');

  class AsyncFail {}
  const rejecting = binary(new ArrayBuffer(2, { maxByteLength: 1 << 20 })).register([
    ['AsyncFail', {
      is: value => value instanceof AsyncFail,
      to: () => Promise.reject(new Error('rejected')),
      from: () => new AsyncFail,
    }],
  ]);
  let reason;
  try { await rejecting.encode(new AsyncFail); }
  catch (error) { reason = error; }
  assert(reason?.message === 'rejected', 'async rejection');
}

// async decode: appended values are resolved in place, synchronously
{
  const blob = new Blob(['hello'], { type: 'text/plain' });
  const codec = binary(new ArrayBuffer(2, { maxByteLength: 1 << 20 })).register(extras);

  const bytes = await codec.encode(blob);
  const decoded = codec.decode(bytes);
  assert(decoded instanceof Blob, 'async Blob instance');
  assert(await decoded.text() === 'hello', 'async Blob text');
  assert(codec.decode(bytes.slice()) instanceof Blob, 'async Blob fresh copy');

  const repeated = codec.decode(await codec.encode([blob, blob, blob]));
  assert(repeated[0] === repeated[1] && repeated[1] === repeated[2], 'async Blob identity');

  const set = new Set([
    new Blob(['a'], { type: 'text/plain' }),
    new Blob(['b'], { type: 'text/plain' }),
  ]);
  const decodedSet = codec.decode(await codec.encode(set));
  assert(decodedSet instanceof Set, 'async Set instance');
  assert(
    (await Promise.all([...decodedSet].map(value => value.text()))).join('') === 'ab',
    'async Set values',
  );

  const map = new Map([
    ['a', new Blob(['x'], { type: 'text/plain' })],
    ['b', new Blob(['y'], { type: 'text/plain' })],
  ]);
  const decodedMap = codec.decode(await codec.encode(map));
  assert(decodedMap instanceof Map, 'async Map instance');
  assert(await decodedMap.get('a').text() === 'x', 'async Map value');

  const blobKey = new Blob(['k'], { type: 'text/plain' });
  const decodedKeyed = codec.decode(await codec.encode(new Map([[blobKey, 'value']])));
  const [key] = decodedKeyed.keys();
  assert(key instanceof Blob, 'async Map key instance');
  assert(await key.text() === 'k', 'async Map key text');
  assert(decodedKeyed.get(key) === 'value', 'async Map keyed value');

  // a __proto__ data property can carry an async value
  const source = {};
  Object.defineProperty(source, '__proto__', {
    value: new Blob(['proto'], { type: 'text/plain' }),
    writable: true,
    enumerable: true,
    configurable: true,
  });
  const decodedProto = codec.decode(await codec.encode(source));
  assert(
    Object.getOwnPropertyDescriptor(decodedProto, '__proto__').value instanceof Blob,
    '__proto__ async value',
  );
  assert(await decodedProto.__proto__.text() === 'proto', '__proto__ async text');
}

// async decode: nested async values, shared references and container deps
{
  class Wrap {
    constructor(value) {
      this.value = value;
    }
  }

  class Direct {
    constructor(value) {
      this.value = value;
    }
  }

  class Ref {
    constructor(value) {
      this.value = value;
    }
  }

  class Copy {
    constructor(value) {
      this.value = value;
    }
  }

  const codec = binary(new ArrayBuffer(2, { maxByteLength: 1 << 20 })).register([
    ...extras,
    ['Wrap', {
      is: value => value instanceof Wrap,
      to: async value => ({ blob: value.value }),
      from: value => new Wrap(value.blob),
    }],
    ['Direct', {
      is: value => value instanceof Direct,
      to: async value => value.value,
      from: value => new Direct(value),
    }],
    ['Ref', {
      is: value => value instanceof Ref,
      to: async value => value.value,
      from: value => new Ref(value),
    }],
    ['Copy', {
      is: value => value instanceof Copy,
      to: value => value.value,
      from: value => new Copy([...value]),
    }],
  ]);

  const wrap = new Wrap(new Blob(['nested'], { type: 'text/plain' }));
  const decodedWrap = codec.decode(await codec.encode(wrap));
  assert(decodedWrap instanceof Wrap, 'nested async wrapper');
  assert(decodedWrap.value instanceof Blob, 'nested async Blob');
  assert(await decodedWrap.value.text() === 'nested', 'nested async text');

  // an async to resolving directly to another async value
  const direct = new Direct(new Blob(['direct'], { type: 'text/plain' }));
  const decodedDirect = codec.decode(await codec.encode(direct));
  assert(decodedDirect instanceof Direct, 'direct async wrapper');
  assert(await decodedDirect.value.text() === 'direct', 'direct async text');

  // async extra referencing the root and a shared container with nested async
  const blob = new Blob(['shared'], { type: 'text/plain' });
  const shared = [blob];
  const target = { shared, copy: new Copy(shared) };
  const value = { target, ref: new Ref(target) };
  const decodedValue = codec.decode(await codec.encode(value));
  assert(decodedValue.ref instanceof Ref, 'async root reference');
  assert(decodedValue.ref.value === decodedValue.target, 'async root reference identity');
  assert(decodedValue.target.copy instanceof Copy, 'async shared container copy');
  assert(decodedValue.target.copy.value[0] instanceof Blob, 'async shared container Blob');
  assert(await decodedValue.target.copy.value[0].text() === 'shared', 'async shared container text');

  // decoded async values can be encoded again (no decoder state leaks out)
  const roundtrip = codec.decode(await codec.encode(decodedValue));
  assert(roundtrip.ref.value === roundtrip.target, 'decoded async re-encode identity');
  assert(roundtrip.target.copy.value[0] instanceof Blob, 'decoded async re-encode Blob');
}

// malformed async references
{
  const codec = binary(new ArrayBuffer(1 << 10));

  throws(
    RangeError,
    () => codec.decode(new Uint8Array([ASYNC, U8, 4])),
    'Invalid async index at byte 1',
  );
  throws(
    RangeError,
    () => codec.decode(new Uint8Array([ASYNC, I8, 0])),
    'Invalid async index at byte 1',
  );
  throws(TypeError, () => codec.decode(new Uint8Array([ASYNC, U8, 0])));
  throws(
    RangeError,
    () => codec.decode(new Uint8Array([
      ASYNC, U8, 0,
      ASYNC, U8, 0,
    ])),
    'Unresolved async dependency',
  );

  // sparse async indices are still read in order
  const sparse = createContext(new ArrayBuffer(64), 0);
  encodeNumber(sparse, 2, ASYNC);
  writeKind(sparse, NULL);
  writeKind(sparse, NULL);
  writeKind(sparse, NULL);
  assert(codec.decode(sparse.view.slice(0, sparse.index)) === null, 'sparse async index');
}

// views: typed arrays and DataView preserve buffer bytes and metadata
{
  const codec = binary(new ArrayBuffer(2, { maxByteLength: 1 << 20 }));

  const buffer = new ArrayBuffer(16);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bytes.length; i++) bytes[i] = i + 1;

  const view = new Uint8Array(buffer, 3, 7);
  const encodedView = codec.encode(view);
  assert(encodedView[0] === VIEW, 'view kind');
  assert(encodedView[1] === viewIds.get('Uint8Array'), 'view type id');
  const decoded = codec.decode(encodedView);
  assert(decoded instanceof Uint8Array, 'view instance');
  assert(decoded.byteOffset === 3, 'view byteOffset');
  assert(decoded.length === 7, 'view length');
  assert(decoded.buffer instanceof ArrayBuffer, 'view regular buffer');
  assert(decoded.buffer.byteLength === 16, 'view buffer length');
  assert(decoded.buffer.resizable === false, 'view fixed buffer');
  assert(same([...new Uint8Array(decoded.buffer)], [...bytes]), 'view surrounding bytes');

  const repeated = codec.decode(codec.encode([view, view]));
  assert(repeated[0] === repeated[1], 'repeated view identity');

  const resizable = new ArrayBuffer(12, { maxByteLength: 64 });
  const resizableBytes = new Uint8Array(resizable);
  resizableBytes.set([9, 8, 7, 6, 5, 4, 3, 2, 1, 0, 11, 12]);
  const resizableView = new Uint8Array(resizable, 2, 5);
  const decodedResizable = codec.decode(codec.encode(resizableView));
  assert(decodedResizable.buffer.resizable === true, 'resizable view buffer');
  assert(decodedResizable.buffer.maxByteLength === 64, 'view maxByteLength');
  assert(decodedResizable.buffer.byteLength === 12, 'view buffer byteLength');
  assert(decodedResizable.byteOffset === 2, 'resizable view byteOffset');
  assert(decodedResizable.length === 5, 'resizable view length');
  assert(same([...new Uint8Array(decodedResizable.buffer)], [...resizableBytes]), 'resizable view bytes');

  // a non-zero maxByteLength is enough to stay resizable
  const bounded = new ArrayBuffer(8, { maxByteLength: 8 });
  const decodedBounded = codec.decode(codec.encode(new Uint8Array(bounded)));
  assert(decodedBounded.buffer.resizable === true, 'maxByteLength === byteLength stays resizable');
  assert(decodedBounded.buffer.maxByteLength === 8, 'maxByteLength === byteLength max');

  // maxByteLength 0 is treated as non-resizable
  const zeroMax = new ArrayBuffer(0, { maxByteLength: 0 });
  const decodedZeroMax = codec.decode(codec.encode(new Uint8Array(zeroMax)));
  assert(decodedZeroMax.buffer.resizable === false, 'maxByteLength 0 is fixed');
  assert(decodedZeroMax.buffer.byteLength === 0, 'maxByteLength 0 buffer length');

  const u16 = new Uint16Array(buffer, 2, 4);
  const decodedU16 = codec.decode(codec.encode(u16));
  assert(decodedU16 instanceof Uint16Array, 'Uint16Array instance');
  assert(decodedU16.byteOffset === 2 && decodedU16.length === 4, 'Uint16Array offset/length');
  assert(same([...new Uint8Array(decodedU16.buffer)], [...bytes]), 'Uint16Array bytes');

  const f32 = new Float32Array(buffer, 4, 3);
  const decodedF32 = codec.decode(codec.encode(f32));
  assert(decodedF32 instanceof Float32Array, 'Float32Array instance');
  assert(decodedF32.byteOffset === 4 && decodedF32.length === 3, 'Float32Array offset/length');

  const i64 = new BigInt64Array(buffer, 0, 2);
  const decodedI64 = codec.decode(codec.encode(i64));
  assert(decodedI64 instanceof BigInt64Array, 'BigInt64Array instance');
  assert(decodedI64.byteOffset === 0 && decodedI64.length === 2, 'BigInt64Array offset/length');

  if (typeof Float16Array === 'function') {
    const f16 = new Float16Array(buffer, 2, 3);
    const decodedF16 = codec.decode(codec.encode(f16));
    assert(decodedF16 instanceof Float16Array, 'Float16Array instance');
  }

  const dataView = new DataView(buffer, 1, 11);
  const decodedDataView = codec.decode(codec.encode(dataView));
  assert(decodedDataView instanceof DataView, 'DataView instance');
  assert(decodedDataView.byteOffset === 1 && decodedDataView.byteLength === 11, 'DataView offset/byteLength');
  assert(same([...new Uint8Array(decodedDataView.buffer)], [...bytes]), 'DataView bytes');

  const empty = codec.decode(codec.encode(new Uint8Array(0)));
  assert(empty instanceof Uint8Array && empty.length === 0, 'empty view');
  assert(empty.buffer.byteLength === 0, 'empty view buffer');

  // every view type available in this runtime has a stable id and roundtrips
  const allBuffer = new ArrayBuffer(64);
  for (const [name, id] of viewIds) {
    const View = viewTypes[id];
    const unit = View.BYTES_PER_ELEMENT ?? 1;
    const byteOffset = unit * 2;
    const value = new View(allBuffer, byteOffset, 2);
    const bytes = codec.encode(value);
    assert(bytes[0] === VIEW, `view kind ${name}`);
    assert(bytes[1] === viewIds.get(name), `view id ${name}`);
    const allDecoded = codec.decode(bytes);
    assert(allDecoded instanceof View, `view instance ${name}`);
    assert(allDecoded.byteOffset === byteOffset, `view offset ${name}`);
    assert(allDecoded.byteLength === value.byteLength, `view bytes ${name}`);
  }

  // a regular view still encodes into a shared target
  const sharedCodec = binary(new SharedArrayBuffer(2, { maxByteLength: 1 << 20 }));
  const sharedDecoded = sharedCodec.decode(sharedCodec.encode(new Uint8Array([4, 5, 6])));
  assert(same([...sharedDecoded], [4, 5, 6]), 'view shared target');

  // shared backing buffers are rejected
  const shared = new SharedArrayBuffer(8);
  throws(TypeError, () => codec.encode(new Uint8Array(shared)));
  throws(TypeError, () => codec.encode(shared), 'SharedArrayBuffer is not supported at byte 0');

  // extended views fall back to the custom registry
  class OddView extends Uint8Array {
    get [Symbol.toStringTag]() { return 'OddView'; }
  }
  const odd = new OddView([1, 2, 3]);
  throws(TypeError, () => codec.encode(odd), 'Unsupported view type');
  const oddCodec = binary(new ArrayBuffer(2, { maxByteLength: 1 << 20 })).register([
    ['OddView', {
      is: value => value instanceof OddView,
      to: value => new Uint8Array(/** @type {Uint8Array} */(value)),
      from: value => new OddView(/** @type {Uint8Array} */(value)),
    }],
  ]);
  const decodedOdd = oddCodec.decode(oddCodec.encode(odd));
  assert(decodedOdd instanceof OddView, 'extended view instance');
  assert(same([...decodedOdd], [1, 2, 3]), 'extended view values');

  // a cross-realm view with an unknown tag is rejected
  const crossView = runInNewContext(
    'Object.defineProperty(new Uint8Array([1, 2]), Symbol.toStringTag, { value: "CrossView" })'
  );
  throws(TypeError, () => codec.encode(crossView), 'Unsupported view type');

  // a view of the codec target cannot be encoded in place
  const target = new ArrayBuffer(16, { maxByteLength: 32 });
  throws(TypeError, () => binary(target).encode(new Uint8Array(target)), 'View is the target buffer at byte 0');

  // fixed target too small for the view header or payload
  throws(RangeError, () => binary(new ArrayBuffer(1)).encode(new Uint8Array(0)));
  throws(RangeError, () => binary(new ArrayBuffer(30)).encode(view));
}

// malformed views and buffers
{
  const codec = binary(new ArrayBuffer(1 << 10));

  const bufferEntry = (byteLength, maxByteLength = 0, bytes = new Uint8Array(byteLength)) => {
    const context = createContext(new ArrayBuffer(1 << 16), 0);
    writeKind(context, BUFFER);
    encodeNumber(context, byteLength);
    encodeNumber(context, maxByteLength);
    context.view.set(bytes, context.index);
    context.index += bytes.length;
    return context.view.slice(0, context.index);
  };

  const entry = (tag, byteOffset, byteLength, bytes = new Uint8Array(4), maxByteLength = 0) => {
    const context = createContext(new ArrayBuffer(1 << 16), 0);
    writeKind(context, VIEW);
    writeKind(context, viewIds.get(tag) ?? 255);
    encodeNumber(context, byteOffset);
    encodeNumber(context, byteLength);
    const buffer = bufferEntry(bytes.length, maxByteLength, bytes);
    context.view.set(buffer, context.index);
    context.index += buffer.length;
    return context.view.slice(0, context.index);
  };

  // buffer entries
  throws(RangeError, () => codec.decode(bufferEntry(-1, 0, new Uint8Array(0))), 'Invalid buffer byteLength at byte 1');
  throws(RangeError, () => codec.decode(bufferEntry(1, -1)), 'Invalid buffer maxByteLength at byte 1');
  throws(RangeError, () => codec.decode(bufferEntry(4, 2)), 'Invalid buffer maxByteLength at byte 1');
  throws(RangeError, () => codec.decode(bufferEntry(4).subarray(0, -1)), 'Truncated buffer at byte 0');

  const badDetail = createContext(new ArrayBuffer(64), 0);
  writeKind(badDetail, BUFFER);
  writeKind(badDetail, NULL);
  throws(RangeError, () => codec.decode(badDetail.view.slice(0, badDetail.index)), 'Invalid buffer detail at byte 1');

  // view entries
  throws(RangeError, () => codec.decode(entry('Nope', 0, 1)), 'Invalid view type at byte 1');

  // the view type id must be present and known
  const tag = createContext(new ArrayBuffer(64), 0);
  writeKind(tag, VIEW);
  throws(RangeError, () => codec.decode(tag.view.slice(0, tag.index)), 'Invalid view type at byte 1');
  throws(RangeError, () => codec.decode(new Uint8Array([VIEW, 255])));

  // view details must be numbers
  const detail = createContext(new ArrayBuffer(64), 0);
  writeKind(detail, VIEW);
  writeKind(detail, viewIds.get('Uint8Array'));
  writeKind(detail, NULL);
  throws(RangeError, () => codec.decode(detail.view.slice(0, detail.index)), 'Invalid view detail at byte 2');

  // the backing buffer must be an ArrayBuffer
  const invalidBuffer = createContext(new ArrayBuffer(64), 0);
  writeKind(invalidBuffer, VIEW);
  writeKind(invalidBuffer, viewIds.get('Uint8Array'));
  encodeNumber(invalidBuffer, 0);
  encodeNumber(invalidBuffer, 1);
  writeKind(invalidBuffer, NULL);
  throws(RangeError, () => codec.decode(invalidBuffer.view.slice(0, invalidBuffer.index)), 'Invalid view buffer at byte 1');

  // a view cannot be backed by itself
  const selfView = createContext(new ArrayBuffer(64), 0);
  writeKind(selfView, VIEW);
  writeKind(selfView, viewIds.get('Uint8Array'));
  encodeNumber(selfView, 0);
  encodeNumber(selfView, 3);
  encodeNumber(selfView, 0, RECURSIVE);
  throws(RangeError, () => codec.decode(selfView.view.slice(0, selfView.index)));

  throws(RangeError, () => codec.decode(entry('Uint8Array', -1, 1)), 'Invalid view byteOffset at byte 1');
  throws(RangeError, () => codec.decode(entry('Uint8Array', 0, -1)), 'Invalid view byteLength at byte 1');
  throws(RangeError, () => codec.decode(entry('Uint8Array', 2, 3)), 'Invalid view range at byte 1');
  throws(RangeError, () => codec.decode(entry('Uint8Array', 0, 1, new Uint8Array(4), 2)));
  throws(RangeError, () => codec.decode(entry('Uint8Array', 0, 1, new Uint8Array(4), 0.5)));
  throws(RangeError, () => codec.decode(entry('Uint16Array', 1, 2)), 'Invalid view alignment at byte 1');
  throws(RangeError, () => codec.decode(entry('Uint16Array', 0, 3)), 'Invalid view alignment at byte 1');

  // truncated view: the buffer at the end is cut
  const valid = codec.encode(new Uint8Array([1, 2, 3]));
  throws(RangeError, () => codec.decode(valid.subarray(0, valid.length - 1)));
}

// native buffers: fixed, resizable, identity and view sharing
{
  const codec = binary(new ArrayBuffer(2, { maxByteLength: 1 << 20 }));

  const fixed = new ArrayBuffer(8);
  new Uint8Array(fixed).set([1, 2, 3, 4, 5, 6, 7, 8]);
  const decodedFixed = codec.decode(codec.encode(fixed));
  assert(decodedFixed instanceof ArrayBuffer, 'ArrayBuffer instance');
  assert(decodedFixed.byteLength === 8, 'ArrayBuffer byteLength');
  assert(decodedFixed.resizable === false, 'fixed ArrayBuffer');
  assert(same([...new Uint8Array(decodedFixed)], [1, 2, 3, 4, 5, 6, 7, 8]), 'ArrayBuffer bytes');

  const resizable = new ArrayBuffer(20, { maxByteLength: 64 });
  const resizableBytes = new Uint8Array(resizable);
  for (let i = 0; i < resizableBytes.length; i++) resizableBytes[i] = i;
  const decodedResizable = codec.decode(codec.encode(resizable));
  assert(decodedResizable.resizable === true, 'resizable ArrayBuffer');
  assert(decodedResizable.maxByteLength === 64, 'ArrayBuffer maxByteLength');
  assert(decodedResizable.byteLength === 20, 'resizable ArrayBuffer byteLength');
  assert(same([...new Uint8Array(decodedResizable)], [...resizableBytes]), 'resizable ArrayBuffer bytes');

  const repeated = codec.decode(codec.encode([fixed, fixed]));
  assert(repeated[0] === repeated[1], 'repeated ArrayBuffer identity');

  const empty = codec.decode(codec.encode(new ArrayBuffer(0)));
  assert(empty instanceof ArrayBuffer && empty.byteLength === 0, 'empty ArrayBuffer');

  // views and buffers share the decoded buffer, whichever is encoded first
  const view = new Uint8Array(resizable, 4, 8);
  const bufferFirst = codec.decode(codec.encode([resizable, view]));
  assert(bufferFirst[1].buffer === bufferFirst[0], 'view shares earlier buffer');
  const viewFirst = codec.decode(codec.encode([view, resizable]));
  assert(viewFirst[0].buffer === viewFirst[1], 'view shares following buffer');

  // an extended ArrayBuffer tag falls back to the registry
  class CustomBuffer extends ArrayBuffer {
    get [Symbol.toStringTag]() { return 'CustomBuffer'; }
  }
  const customBuffer = new CustomBuffer(4);
  new Uint8Array(customBuffer).set([1, 2, 3, 4]);
  const bufferCodec = binary(new ArrayBuffer(2, { maxByteLength: 1 << 20 })).register([
    ['CustomBuffer', {
      is: value => value instanceof CustomBuffer,
      to: value => new Uint8Array(value).slice(),
      from: value => {
        const view = /** @type {Uint8Array} */(value);
        const buffer = new CustomBuffer(view.byteLength);
        new Uint8Array(buffer).set(view);
        return buffer;
      },
    }],
  ]);
  const decodedCustomBuffer = bufferCodec.decode(bufferCodec.encode(customBuffer));
  assert(decodedCustomBuffer instanceof CustomBuffer, 'extended ArrayBuffer instance');
  assert(same([...new Uint8Array(decodedCustomBuffer)], [1, 2, 3, 4]), 'extended ArrayBuffer bytes');

  // a native view over an extended buffer follows the same custom buffer
  const customView = new Uint8Array(customBuffer, 1, 2);
  const customPair = bufferCodec.decode(bufferCodec.encode({ view: customView, buffer: customBuffer }));
  assert(customPair.view.buffer === customPair.buffer, 'extended buffer view identity');
  assert(customPair.view.byteOffset === 1 && customPair.view.length === 2, 'extended buffer view range');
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
  assert(reader.decode(writer.encode(date)) instanceof Date, 'native Date retained');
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

  // short ASCII strings have a dedicated kind and a one-byte length
  const field = codec.encode('field');
  assert(field[0] === ASCII, 'ascii kind');
  assert(field[1] === 5 && field.byteLength === 7, 'ascii header');
  assert(codec.decode(field) === 'field', 'ascii decode');
  assert(codec.decode(new Uint8Array([ASCII, 3, 97, 98, 99])) === 'abc', 'manual ascii');
  assert(codec.decode(new Uint8Array([ASCII, 0])) === '', 'empty ascii');
  throws(RangeError, () => codec.decode(new Uint8Array([ASCII])));
  throws(RangeError, () => codec.decode(new Uint8Array([ASCII, 2, 97])));

  // only short ASCII uses the dedicated kind
  assert(codec.encode('a'.repeat(61))[0] === ASCII, 'ascii threshold');
  assert(codec.encode('a'.repeat(62))[0] === STRING, 'regular string threshold');
  assert(codec.encode('é')[0] === STRING, 'non-ascii string kind');

  // tiny strings are cheaper inline than as RECURSIVE references
  const empty = codec.encode(['', '', '']);
  assert(empty.byteLength === 9, 'empty strings stay inline');
  assert(!empty.includes(RECURSIVE), 'empty strings skip the cache');
  assert(same(codec.decode(empty), ['', '', '']), 'empty strings roundtrip');

  const tiny = codec.encode(['a', 'a', 'ab', 'ab']);
  assert(tiny.byteLength === 17, 'tiny strings stay inline');
  assert(!tiny.includes(RECURSIVE), 'tiny strings skip the cache');
  assert(same(codec.decode(tiny), ['a', 'a', 'ab', 'ab']), 'tiny strings roundtrip');

  // fixed targets too small for the fast and general paths
  throws(RangeError, () => binary(new ArrayBuffer(3)).encode('hi'));
  const short = binary(new ArrayBuffer(4));
  assert(short.decode(short.encode('hi')) === 'hi', 'short ascii exact fit');
  throws(RangeError, () => binary(new ArrayBuffer(4)).encode('é'));
  throws(RangeError, () => binary(new ArrayBuffer(100)).encode('a'.repeat(100)));

  // a fixed target that does not fit the optimistic reserve but fits exactly
  const exact = binary(new ArrayBuffer(120));
  assert(exact.decode(exact.encode('a'.repeat(100))) === 'a'.repeat(100), 'exact string fit');

  // impossible string lengths are rejected before allocation
  const context = createContext(new ArrayBuffer(64), 0);
  throws(RangeError, () => encodeString(context, { length: MAX_STRING + 1 }));

  // malformed/truncated string entries
  throws(RangeError, () => codec.decode(new Uint8Array([STRING])));
  throws(RangeError, () => codec.decode(new Uint8Array([STRING, I8, 0])));
  throws(RangeError, () => codec.decode(new Uint8Array([STRING, U8, 2, 97])));
}

// browser-like codecs: strings copy through a regular ArrayBuffer
{
  const context = createContext(new ArrayBuffer(1 << 10), 0);
  context.copy = true;
  const decoder = {
    data: context.data,
    view: context.view,
    index: 0,
    copy: true,
  };

  for (const value of ['héllo', '😀', 'a'.repeat(100), 'é'.repeat(100)]) {
    context.index = 0;
    encodeString(context, value);
    decoder.view = context.view;
    decoder.index = 0;
    assert(decodeString(decoder) === value, `copy string ${value.length}`);
  }

  // fixed copy target that cannot fit the encoded entry
  const small = createContext(new ArrayBuffer(4), 0);
  small.copy = true;
  throws(RangeError, () => encodeString(small, 'é'));
}

// non-zero base offsets and views over the same buffer at other offsets
{
  const buffer = new ArrayBuffer(1 << 10);
  const offsetCodec = binary(buffer, 8);
  const encoded = offsetCodec.encode('offset');
  assert(encoded.byteOffset === 8, 'encoded at base offset');
  assert(offsetCodec.decode(encoded) === 'offset', 'decode at base offset');

  const plainCodec = binary(buffer);
  const plain = plainCodec.encode('plain');
  assert(offsetCodec.decode(plain) === 'plain', 'decode same-buffer view at another offset');

  // growth reserves capacity from the absolute buffer start, not the base
  const growable = new ArrayBuffer(16, { maxByteLength: 1 << 17 });
  const growCodec = binary(growable, 8);
  const wide = 'x'.repeat(70_000);
  assert(growCodec.decode(growCodec.encode(wide)) === wide, 'growth at base offset');
  assert(growable.byteLength > 70_008, 'base offset growth capacity');
}

// arrays, objects, recursion, normalization, malformed buffers
{
  const codec = binary(new ArrayBuffer(2, { maxByteLength: 1 << 20 }));
  const values = [
    ['a', 'b', 'a'],
    [['a'], 'a', ['b', 'a']],
    [1, 'a', true, false, null, 2n, 0.5],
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
  throws(TypeError, () => codec.encode(() => {}));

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
  throws(RangeError, () => codec.decode(new Uint8Array([ARRAY, I8, 0])), 'Invalid array length at byte 1');
  throws(RangeError, () => codec.decode(new Uint8Array([OBJECT, I8, 0])), 'Invalid object size at byte 1');
  throws(RangeError, () => codec.decode(new Uint8Array([OBJECT, U8, 1, FALSE])), 'Invalid object key at byte 3');
  throws(RangeError, () => codec.decode(new Uint8Array([OBJECT, U8, 1, NUMBER, U8, 1])), 'Invalid object key at byte 3');
  throws(RangeError, () => codec.decode(new Uint8Array([OBJECT, U8, 1, RECURSIVE, U8, 5])), 'Invalid object key at byte 4');
  throws(RangeError, () => codec.decode(new Uint8Array([RECURSIVE, U8, 0])), 'Invalid recursive offset at byte 1');
  throws(RangeError, () => codec.decode(new Uint8Array([RECURSIVE, U8, 4, NUMBER, U8, 1])), 'Invalid recursive offset at byte 1');
  throws(TypeError, () => codec.decode(new Uint8Array([200])));

  // recursive object key that has not been decoded before (cache miss path)
  const lateKey = codec.decode(new Uint8Array([
    OBJECT, U8, 1,
    RECURSIVE, U8, 7,
    NULL,
    STRING, U8, 1, 97,
  ]));
  assert(same(lateKey, { a: null }), 'late recursive key');

  // top-level recursive value (creates the cache and follows the target)
  assert(codec.decode(new Uint8Array([
    RECURSIVE, U8, 3,
    STRING, U8, 1, 97,
  ])) === 'a');

  // truncated structures
  throws(TypeError, () => codec.decode(new Uint8Array([ARRAY, U8, 1])));
  throws(TypeError, () => codec.decode(new Uint8Array([OBJECT, U8, 1, STRING, U8, 1, 97])));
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

// regressions from the codec audit
{
  // truncated strings must respect the decoder input boundary
  const codec = binary(new ArrayBuffer(1 << 10));
  const hello = codec.encode('hello');
  throws(RangeError, () => codec.decode(hello.subarray(0, hello.length - 1)));
  throws(RangeError, () => codec.decode(new Uint8Array(hello).subarray(0, hello.length - 1)));

  // short ASCII decode fast path
  const ascii = 'a'.repeat(31);
  assert(codec.decode(codec.encode(ascii)) === ascii, 'short ascii');

  // direct target buffers are refused before reading/writing them
  const target = new ArrayBuffer(1 << 10);
  throws(TypeError, () => binary(target).encode(target), 'Buffer is the target buffer at byte 0');
  if (typeof Buffer === 'function' && Buffer.isBuffer) {
    throws(
      TypeError,
      () => binary(target).encode(Buffer.from(target)),
      'View is the target buffer at byte 0',
    );
  }

  // no F16 partial write on a fixed buffer that cannot fit the F32 entry
  const fixed = new ArrayBuffer(4);
  const fixedView = new Uint8Array(fixed);
  throws(RangeError, () => binary(fixed).encode(Math.fround(0.1)));
  assert(fixedView.every(byte => byte === 0), 'no partial F16 write');

  // Node/Bun Buffer must not publish its 64 KiB slab
  if (typeof Buffer === 'function' && Buffer.isBuffer) {
    const pooled = Buffer.from('hello');
    const encoded = codec.encode(pooled);
    assert(encoded.byteLength < 64, 'Buffer does not leak the slab');
    const decoded = codec.decode(encoded);
    assert(decoded instanceof Uint8Array, 'Buffer decodes as Uint8Array');
    assert(new TextDecoder().decode(decoded) === 'hello', 'Buffer bytes');
  }

  // a self-referential native custom must throw instead of overflowing
  const extrasCodec = binary(new ArrayBuffer(2, { maxByteLength: 1 << 16 })).register(extras);
  const map = new Map;
  map.set('self', map);
  const mapBytes = await extrasCodec.encode(map);
  throws(RangeError, () => extrasCodec.decode(mapBytes));

  // cyclic containers still propagate async dependencies to later customs
  class Copy {
    constructor(value) {
      this.value = value;
    }
  }

  const copyCodec = binary(new ArrayBuffer(2, { maxByteLength: 1 << 20 })).register([
    ...extras,
    ['Copy', {
      is: value => value instanceof Copy,
      to: value => value.value,
      from: value => ({ blob: value.b.blob, value }),
    }],
  ]);
  const a = {};
  const b = { a, date: new Date(0) };
  a.b = b;
  b.blob = new Blob(['cyclic'], { type: 'text/plain' });
  const decoded = copyCodec.decode(await copyCodec.encode([b, a, new Copy(a)]));
  assert(decoded[2].blob instanceof Blob, 'cyclic container async dependency');
  assert(await decoded[2].blob.text() === 'cyclic', 'cyclic container async value');
  assert(decoded[2].value === decoded[1], 'cyclic container identity');

  // per-scope tracking cache does not leak dependencies across custom scopes
  class First {
    constructor(value) {
      this.value = value;
    }
  }
  class Second {
    constructor(value) {
      this.value = value;
    }
  }
  const scopeCodec = binary(new ArrayBuffer(2, { maxByteLength: 1 << 20 })).register([
    ...extras,
    ['First', {
      is: value => value instanceof First,
      to: value => [value.value, value.value],
      from: ([a, b]) => ({ blob: a.blob, same: a === b }),
    }],
    ['Second', {
      is: value => value instanceof Second,
      to: value => value.value,
      from: value => ({ blob: value.blob }),
    }],
  ]);
  const scopedShared = { blob: new Blob(['scoped'], { type: 'text/plain' }) };
  const scoped = scopeCodec.decode(await scopeCodec.encode([
    scopedShared,
    new First(scopedShared),
    new Second(scopedShared),
  ]));
  assert(scoped[1].blob instanceof Blob && scoped[1].same, 'same-scope container tracking');
  assert(scoped[2].blob instanceof Blob, 'new-scope container tracking');
  assert(await scoped[1].blob.text() === 'scoped', 'same-scope blob value');
  assert(await scoped[2].blob.text() === 'scoped', 'new-scope blob value');
}

// web-only extras: real converters when classes are available
{
  const saved = {};
  const names = [
    'DataTransfer',
    'DOMMatrix',
    'DOMMatrixReadOnly',
    'DOMPoint',
    'DOMPointReadOnly',
    'DOMQuad',
    'DOMRect',
    'DOMRectReadOnly',
    'FileList',
    'ImageData',
  ];

  class FakeImageData {
    constructor(data, width, height, options = {}) {
      this.data = data;
      this.width = width;
      this.height = height;
      this.colorSpace = options.colorSpace;
    }
  }

  class FakeMatrix {
    constructor(values) {
      if (values.length === 6) {
        this.is2D = true;
        [this.a, this.b, this.c, this.d, this.e, this.f] = values;
      }
      else {
        this.is2D = false;
        const keys = [
          'm11', 'm12', 'm13', 'm14',
          'm21', 'm22', 'm23', 'm24',
          'm31', 'm32', 'm33', 'm34',
          'm41', 'm42', 'm43', 'm44',
        ];
        keys.forEach((key, i) => this[key] = values[i]);
      }
    }
    toFloat64Array() {
      if (this.is2D) {
        return [
          this.a, this.b, 0, 0,
          this.c, this.d, 0, 0,
          0, 0, 1, 0,
          this.e, this.f, 0, 1,
        ];
      }
      return [
        this.m11, this.m12, this.m13, this.m14,
        this.m21, this.m22, this.m23, this.m24,
        this.m31, this.m32, this.m33, this.m34,
        this.m41, this.m42, this.m43, this.m44,
      ];
    }
  }

  class FakeMatrixReadOnly extends FakeMatrix {}
  class FakePoint {
    constructor(x, y, z, w) {
      this.x = x;
      this.y = y;
      this.z = z;
      this.w = w;
    }
  }
  class FakePointReadOnly extends FakePoint {}
  class FakeRect {
    constructor(x, y, width, height) {
      this.x = x;
      this.y = y;
      this.width = width;
      this.height = height;
    }
  }
  class FakeRectReadOnly extends FakeRect {}
  class FakeQuad {
    constructor(p1, p2, p3, p4) {
      this.p1 = p1;
      this.p2 = p2;
      this.p3 = p3;
      this.p4 = p4;
    }
  }
  class FakeFileList {
    constructor(files) {
      this.files = files;
    }
    [Symbol.iterator]() {
      return this.files[Symbol.iterator]();
    }
  }
  class FakeDataTransfer {
    constructor() {
      const files = [];
      this.items = {
        add: file => files.push(file),
      };
      this.files = new FakeFileList(files);
    }
  }

  for (const name of names)
    saved[name] = globalThis[name];

  Object.assign(globalThis, {
    DataTransfer: FakeDataTransfer,
    DOMMatrix: FakeMatrix,
    DOMMatrixReadOnly: FakeMatrixReadOnly,
    DOMPoint: FakePoint,
    DOMPointReadOnly: FakePointReadOnly,
    DOMQuad: FakeQuad,
    DOMRect: FakeRect,
    DOMRectReadOnly: FakeRectReadOnly,
    FileList: FakeFileList,
    ImageData: FakeImageData,
  });

  try {
    const webExtras = await import('../src/binary/extras.js?web');
    assert(webExtras.default.length === 14, 'web extras default length');

    const [, imageEntry] = webExtras.imageData;
    const data = new Uint8ClampedArray([1, 2, 3, 4]);
    const image = new FakeImageData(data, 1, 1, { colorSpace: 'display-p3' });
    assert(imageEntry.is(image), 'ImageData is');
    const imageBack = imageEntry.from(imageEntry.to(image));
    assert(imageBack instanceof FakeImageData, 'ImageData from');
    assert(imageBack.width === 1 && imageBack.height === 1, 'ImageData dimensions');
    assert(imageBack.data === data && imageBack.colorSpace === 'display-p3', 'ImageData payload');

    const [, matrixEntry] = webExtras.domMatrix;
    const matrix2D = new FakeMatrix([1, 2, 3, 4, 5, 6]);
    const matrix2DBack = matrixEntry.from(matrixEntry.to(matrix2D));
    assert(matrix2DBack instanceof FakeMatrix && matrix2DBack.is2D, '2D matrix');
    assert(matrix2DBack.a === 1 && matrix2DBack.f === 6, '2D matrix values');
    const matrix3DValues = Array.from({ length: 16 }, (_, i) => i + 1);
    const matrix3D = new FakeMatrix(matrix3DValues);
    const matrix3DBack = matrixEntry.from(matrixEntry.to(matrix3D));
    assert(!matrix3DBack.is2D && matrix3DBack.m44 === 16, '3D matrix');
    const matrixReadOnlyBack = webExtras.domMatrixReadOnly[1].from(
      webExtras.domMatrixReadOnly[1].to(new FakeMatrixReadOnly([1, 0, 0, 1, 0, 0]))
    );
    assert(matrixReadOnlyBack instanceof FakeMatrixReadOnly, 'DOMMatrixReadOnly');

    const [, pointEntry] = webExtras.domPoint;
    const pointBack = pointEntry.from(pointEntry.to(new FakePoint(1, 2, 3, 4)));
    assert(pointBack instanceof FakePoint && pointBack.w === 4, 'DOMPoint');
    const pointReadOnlyBack = webExtras.domPointReadOnly[1].from(
      webExtras.domPointReadOnly[1].to(new FakePointReadOnly(1, 2, 3, 4))
    );
    assert(pointReadOnlyBack instanceof FakePointReadOnly, 'DOMPointReadOnly');

    const [, rectEntry] = webExtras.domRect;
    const rectBack = rectEntry.from(rectEntry.to(new FakeRect(1, 2, 3, 4)));
    assert(rectBack instanceof FakeRect && rectBack.height === 4, 'DOMRect');
    const rectReadOnlyBack = webExtras.domRectReadOnly[1].from(
      webExtras.domRectReadOnly[1].to(new FakeRectReadOnly(1, 2, 3, 4))
    );
    assert(rectReadOnlyBack instanceof FakeRectReadOnly, 'DOMRectReadOnly');

    const [, quadEntry] = webExtras.domQuad;
    const quad = new FakeQuad(
      new FakePoint(1, 2, 0, 1),
      new FakePoint(3, 4, 0, 1),
      new FakePoint(5, 6, 0, 1),
      new FakePoint(7, 8, 0, 1),
    );
    const quadBack = quadEntry.from(quadEntry.to(quad));
    assert(quadBack instanceof FakeQuad, 'DOMQuad');
    assert(quadBack.p4.x === 7 && quadBack.p4.y === 8, 'DOMQuad points');

    const [, fileListEntry] = webExtras.fileList;
    const file = new File(['hello'], 'a.txt', {
      type: 'text/plain',
      lastModified: 123,
    });
    const list = new FakeFileList([file]);
    assert(fileListEntry.is(list), 'FileList is');
    const listBack = fileListEntry.from(await fileListEntry.to(list));
    assert(listBack instanceof FakeFileList, 'FileList from');
    const files = [...listBack];
    assert(files.length === 1 && files[0].name === 'a.txt', 'FileList file name');
    assert(files[0].lastModified === 123, 'FileList file metadata');
    assert(await files[0].text() === 'hello', 'FileList file bytes');
  }
  finally {
    for (const name of names) {
      if (saved[name] === undefined) delete globalThis[name];
      else globalThis[name] = saved[name];
    }
  }
}

console.log('binary tests passed');
