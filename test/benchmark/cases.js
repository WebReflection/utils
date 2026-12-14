import { deepStrictEqual } from 'node:assert/strict';

const text = 'The quick brown fox jumps over the lazy dog. ';
const fill = (unit, length) => unit.repeat(Math.ceil(length / unit.length)).slice(0, length);

const objectSmall = {
  id: 42,
  name: 'benchmark',
  active: true,
  score: 0.5,
  tags: ['alpha', 'beta', 'gamma'],
  meta: { nested: true, count: 3 },
  none: null,
};

const objectLarge = Object.fromEntries(
  Array.from({ length: 1024 }, (_, i) => [
    `key${i}`,
    i % 2 ? `value-${i}` : i,
  ])
);

const objectRepeated = Array.from({ length: 256 }, (_, i) => ({
  id: i,
  name: `record-${i}`,
  active: i % 2 === 0,
  score: i / 3,
  tag: `tag-${i % 8}`,
}));

// distinct backing buffers, so this mostly measures view/header overhead
const viewHeavy = Array.from(
  { length: 128 },
  (_, i) => new Uint8Array(16).fill(i)
);

const tree = (depth, breadth, id = 0) => ({
  id,
  label: `node-${id}`,
  children: depth ?
    Array.from({ length: breadth }, (_, i) =>
      tree(depth - 1, breadth, id * breadth + i + 1)) :
    [],
});

const shared = { id: 1, text: 'shared', values: [1, 2, 3] };
const sharedRefs = {
  first: shared,
  second: shared,
  list: [shared, shared],
  nested: { shared },
};

const cycleObject = { name: 'cycle', items: [] };
cycleObject.self = cycleObject;
cycleObject.items.push(cycleObject);

const cycleArray = ['cycle', []];
cycleArray[1].push(cycleArray);

const uniqueSymbol = Symbol('benchmark-unique');

const json = {
  verify: value => decoded => deepStrictEqual(decoded, value),
};

const identity = {
  verify: value => decoded => {
    if (value.first) {
      deepStrictEqual(decoded.first, value.first);
      if (
        decoded.first !== decoded.second ||
        decoded.first !== decoded.list[0] ||
        decoded.first !== decoded.list[1] ||
        decoded.first !== decoded.nested.shared
      )
        throw new Error('shared references are not identical');
    }
    else if (value.self) {
      if (decoded.self !== decoded || decoded.items[0] !== decoded)
        throw new Error('object cycle is not preserved');
    }
    else if (decoded[1][0] !== decoded) {
      throw new Error('array cycle is not preserved');
    }
  },
};

const symbols = {
  verify: decoded => {
    if (decoded[0] !== Symbol.iterator)
      throw new Error('well-known symbol identity is not preserved');
    if (decoded[1] !== Symbol.for('benchmark-global'))
      throw new Error('global symbol identity is not preserved');
    if (decoded[2].description !== uniqueSymbol.description)
      throw new Error('unique symbol description is not preserved');
  },
};

export const cases = [
  {
    name: 'string/short',
    scale: 'small',
    value: 'hello world',
    ...json,
  },
  {
    name: 'string/1KiB ASCII',
    scale: 'medium',
    value: fill(text, 1024),
    ...json,
  },
  {
    name: 'string/64KiB ASCII',
    scale: 'large',
    value: fill(text, 65536),
    ...json,
  },
  {
    name: 'string/4KiB Unicode',
    scale: 'medium',
    value: fill('héllo 😀 漢字 ', 4096),
    ...json,
  },
  {
    name: 'array/10 numbers',
    scale: 'small',
    value: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
    ...json,
  },
  {
    name: 'array/16K numbers',
    scale: 'large',
    value: Array.from({ length: 16384 }, (_, i) => (i * 37) % 65536 - 32768),
    ...json,
  },
  {
    name: 'object/small',
    scale: 'small',
    value: objectSmall,
    ...json,
  },
  {
    name: 'object/1K keys',
    scale: 'large',
    value: objectLarge,
    ...json,
  },
  {
    name: 'object/repeated keys',
    scale: 'medium',
    value: objectRepeated,
    ...json,
  },
  {
    name: 'views/128x16B',
    scale: 'medium',
    value: viewHeavy,
    requires: { views: true },
    ...json,
  },
  {
    name: 'array/nested tree',
    scale: 'medium',
    value: tree(5, 4),
    ...json,
  },
  {
    name: 'graph/shared refs',
    scale: 'small',
    value: sharedRefs,
    requires: { identity: true },
    ...identity,
  },
  {
    name: 'graph/object cycle',
    scale: 'small',
    value: cycleObject,
    requires: { identity: true },
    ...identity,
  },
  {
    name: 'graph/array cycle',
    scale: 'small',
    value: cycleArray,
    requires: { identity: true },
    ...identity,
  },
  {
    name: 'bigint/wide',
    scale: 'small',
    value: [5n, -5n, 2n ** 100n, -(2n ** 100n)],
    requires: { bigint: true },
    verify: value => decoded => deepStrictEqual(decoded, value),
  },
  {
    name: 'symbols',
    scale: 'small',
    value: [Symbol.iterator, Symbol.for('benchmark-global'), uniqueSymbol],
    requires: { symbols: true },
    ...symbols,
  },
];
