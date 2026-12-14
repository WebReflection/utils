import { serialize, deserialize } from 'node:v8';

import binary from '../../src/binary/index.js';

import { Shared, decode as flattedDecode, encode as flattedEncode } from 'flatted-view';
import { Encoder } from 'cbor-x';
import { encodeInto as cborgEncodeInto, decode as cborgDecode } from 'cborg';
import { Packr } from 'msgpackr';
import { encode as msgpackEncode, decode as msgpackDecode } from '@msgpack/msgpack';

export const INITIAL_BYTES = 1 << 10;
export const MAX_BYTES = 1 << 24;

const encoder = new TextEncoder;
const decoder = new TextDecoder;

/**
 * @param {SharedArrayBuffer|ArrayBuffer} sharedBuffer
 * @param {Uint8Array} sharedView
 */
const createCopy = (sharedBuffer, sharedView) => bytes => {
  const length = bytes.byteLength ?? bytes.length;
  sharedView.set(bytes, 0);
  return length;
};

export const codecs = [
  {
    name: 'utils/binary',
    short: 'binary',
    target: 'growable',
    supports: { identity: true, bigint: true, symbols: true, views: true },
    create(sharedBuffer, sharedView) {
      const codec = binary(sharedBuffer, 0);
      return {
        encode: value => codec.encode(value).byteLength,
        decode: length => codec.decode(sharedView.subarray(0, length)),
      };
    },
  },
  {
    name: 'flatted-view',
    short: 'flatted',
    target: 'copy',
    supports: { identity: true, bigint: true, symbols: true, views: true },
    create(sharedBuffer, sharedView) {
      const copy = createCopy(sharedBuffer, sharedView);
      return {
        encode: value => copy(flattedEncode(value)),
        decode: length => flattedDecode(sharedView.subarray(0, length)),
      };
    },
  },
  {
    name: 'flatted-view (Shared)',
    short: 'flatted/Shared',
    target: 'growable',
    supports: { identity: true, bigint: true, symbols: true, views: true },
    create(sharedBuffer) {
      const output = new Shared(sharedBuffer, 0);
      return {
        encode(value) {
          output.length = 0;
          flattedEncode(value, { output, set: true });
          return output.length;
        },
        decode(length) {
          output.length = length;
          return flattedDecode(output);
        },
      };
    },
  },
  {
    name: 'cbor-x',
    short: 'cbor-x',
    target: 'copy',
    supports: { identity: false, bigint: true, symbols: false, views: true },
    create(sharedBuffer, sharedView) {
      const cbor = new Encoder();
      const copy = createCopy(sharedBuffer, sharedView);
      return {
        encode: value => copy(cbor.encode(value)),
        decode: length => cbor.decode(sharedView.subarray(0, length)),
      };
    },
  },
  {
    name: 'cbor-x (structuredClone)',
    short: 'cbor-x/clone',
    target: 'copy',
    supports: { identity: true, bigint: true, symbols: false, views: true },
    create(sharedBuffer, sharedView) {
      const cbor = new Encoder({ structuredClone: true });
      const copy = createCopy(sharedBuffer, sharedView);
      return {
        encode: value => copy(cbor.encode(value)),
        decode: length => cbor.decode(sharedView.subarray(0, length)),
      };
    },
  },
  {
    name: 'cborg',
    short: 'cborg',
    target: 'preallocated',
    supports: { identity: false, bigint: false, symbols: false, views: true },
    create(sharedBuffer, sharedView) {
      return {
        encode: value => cborgEncodeInto(value, sharedView).written,
        decode: length => cborgDecode(sharedView.subarray(0, length)),
      };
    },
  },
  {
    name: 'msgpackr',
    short: 'msgpackr',
    target: 'copy',
    supports: { identity: false, bigint: false, symbols: false, views: true },
    create(sharedBuffer, sharedView) {
      const msgpack = new Packr();
      const copy = createCopy(sharedBuffer, sharedView);
      return {
        encode: value => copy(msgpack.pack(value)),
        decode: length => msgpack.unpack(sharedView.subarray(0, length)),
      };
    },
  },
  {
    name: 'msgpackr (structuredClone)',
    short: 'msgpackr/clone',
    target: 'copy',
    supports: { identity: true, bigint: true, symbols: false, views: true },
    create(sharedBuffer, sharedView) {
      const msgpack = new Packr({ structuredClone: true });
      const copy = createCopy(sharedBuffer, sharedView);
      return {
        encode: value => copy(msgpack.pack(value)),
        decode: length => msgpack.unpack(sharedView.subarray(0, length)),
      };
    },
  },
  {
    name: '@msgpack/msgpack',
    short: 'msgpack',
    target: 'copy',
    supports: { identity: false, bigint: false, symbols: false, views: true },
    create(sharedBuffer, sharedView) {
      const copy = createCopy(sharedBuffer, sharedView);
      return {
        encode: value => copy(msgpackEncode(value)),
        decode: length => msgpackDecode(sharedView.subarray(0, length)),
      };
    },
  },
  {
    name: 'v8',
    short: 'v8',
    target: 'copy',
    supports: { identity: true, bigint: true, symbols: false, views: true },
    create(sharedBuffer, sharedView) {
      const copy = createCopy(sharedBuffer, sharedView);
      return {
        encode: value => copy(serialize(value)),
        decode: length => deserialize(sharedView.subarray(0, length)),
      };
    },
  },
  {
    name: 'JSON',
    short: 'JSON',
    target: 'copy',
    supports: { identity: false, bigint: false, symbols: false, views: false },
    create(sharedBuffer, sharedView) {
      const copy = createCopy(sharedBuffer, sharedView);
      return {
        encode: value => copy(encoder.encode(JSON.stringify(value))),
        decode: length => JSON.parse(decoder.decode(sharedView.subarray(0, length))),
      };
    },
  },
];
