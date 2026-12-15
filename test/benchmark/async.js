import binary from '../../src/binary/index.js';
import extras from '../../src/binary/extras.js';
import {
  Shared,
  decode as flattedDecode,
  encode as flattedEncode,
} from 'flatted-view/extras';

const args = process.argv.slice(2);
const flag = name => args.includes(`--${name}`);
const option = (name, fallback) => {
  const prefix = `--${name}=`;
  const value = args.find(arg => arg.startsWith(prefix));
  return value === void 0 ? fallback : value.slice(prefix.length);
};

const quick = flag('quick');
const samples = Number(option('samples', quick ? 3 : 5));
const targetMs = Number(option('target', quick ? 5 : 20));
const caseFilter = option('case', '');
const INITIAL_BYTES = 1 << 10;
const MAX_BYTES = 1 << 24;
const MAX_ITERATIONS = 1024;
const targetNs = targetMs * 1e6;

const now = () => Number(process.hrtime.bigint());
const median = values => values.slice().sort((a, b) => a - b)[values.length >> 1];

const formatTime = ns => (
  ns >= 1e6 ? `${(ns / 1e6).toFixed(3)} ms` :
  ns >= 1e3 ? `${(ns / 1e3).toFixed(2)} µs` :
  `${ns.toFixed(0)} ns`
);

const formatSize = bytes => (
  bytes >= 1e6 ? `${(bytes / 1e6).toFixed(2)} MB` :
  bytes >= 1024 ? `${(bytes / 1024).toFixed(2)} KiB` :
  `${bytes} B`
);

const formatFactor = factor => `${factor.toFixed(2)}x`;

const bytes = size => {
  const value = new Uint8Array(size);
  for (let i = 0; i < size; i++) value[i] = (i * 31) & 0xFF;
  return value;
};

const blobOf = size => new Blob([bytes(size)], {
  type: 'application/octet-stream',
});

const blobCases = [
  ['blob/1KiB', () => blobOf(1 << 10), 1 << 10],
  ['blob/64KiB', () => blobOf(1 << 16), 1 << 16],
  ['blob/1MiB', () => blobOf(1 << 20), 1 << 20],
  ['array/8x1KiB', () => Array.from({ length: 8 }, () => blobOf(1 << 10)), 8 << 10],
  ['object/4x16KiB', () => ({
    files: Array.from({ length: 4 }, () => blobOf(1 << 14)),
  }), 4 << 14],
];

const cases = blobCases.filter(([name]) => name.includes(caseFilter));

const blobsOf = value => (
  Array.isArray(value) ? value : value.files || [value]
);

const verify = async (expected, decoded) => {
  const wanted = blobsOf(expected);
  const actual = blobsOf(decoded);
  if (actual.length !== wanted.length)
    throw new Error('decoded Blob count mismatch');
  for (let i = 0; i < wanted.length; i++) {
    const value = actual[i];
    if (!(value instanceof Blob))
      throw new Error('decoded value is not a Blob');
    if (value.type !== wanted[i].type)
      throw new Error('decoded Blob type mismatch');
    const [a, b] = await Promise.all([
      wanted[i].arrayBuffer(),
      value.arrayBuffer(),
    ]);
    if (a.byteLength !== b.byteLength)
      throw new Error('decoded Blob size mismatch');
    const av = new Uint8Array(a);
    const bv = new Uint8Array(b);
    for (let j = 0; j < av.length; j++)
      if (av[j] !== bv[j])
        throw new Error('decoded Blob bytes mismatch');
  }
};

const timeSync = (fn, iterations) => {
  const start = now();
  for (let i = 0; i < iterations; i++) fn();
  return now() - start;
};

const timeAsync = async (fn, iterations) => {
  const start = now();
  for (let i = 0; i < iterations; i++) await fn();
  return now() - start;
};

const calibrateSync = fn => {
  let iterations = 1;
  while (iterations < MAX_ITERATIONS) {
    if (timeSync(fn, iterations) >= targetNs) return iterations;
    iterations *= 2;
  }
  return MAX_ITERATIONS;
};

const calibrateAsync = async fn => {
  let iterations = 1;
  while (iterations < MAX_ITERATIONS) {
    if (await timeAsync(fn, iterations) >= targetNs) return iterations;
    iterations *= 2;
  }
  return MAX_ITERATIONS;
};

const benchmarkSync = fn => {
  for (let i = 0; i < 2; i++) fn();
  const iterations = calibrateSync(fn);
  const results = [];
  for (let i = 0; i < samples; i++) {
    global.gc?.();
    results.push(timeSync(fn, iterations) / iterations);
  }
  return median(results);
};

const benchmarkAsync = async fn => {
  for (let i = 0; i < 2; i++) await fn();
  const iterations = await calibrateAsync(fn);
  const results = [];
  for (let i = 0; i < samples; i++) {
    global.gc?.();
    results.push(await timeAsync(fn, iterations) / iterations);
  }
  return median(results);
};

const createBinary = sab => {
  const codec = binary(sab).register(extras);
  return {
    name: 'utils/binary',
    async encode(value) {
      const encoded = await codec.encode(value);
      return {
        length: encoded.byteLength,
        decode() {
          return codec.decode(encoded);
        },
      };
    },
  };
};

const createFlatted = sab => {
  const output = new Shared(sab);
  return {
    name: 'flatted-view/extras',
    async encode(value) {
      output.length = 0;
      await flattedEncode(value, { output, set: true });
      const length = output.length;
      return {
        length,
        decode() {
          output.length = length;
          return flattedDecode(output);
        },
      };
    },
  };
};

const targetOf = size => new SharedArrayBuffer(
  Math.max(INITIAL_BYTES, size),
  { maxByteLength: MAX_BYTES }
);

const results = [];

for (const [name, create, sourceBytes] of cases) {
  const value = create();
  const targetBytes = Math.max(INITIAL_BYTES, sourceBytes * 2 + (1 << 16));

  const row = { name, sourceBytes };
  for (const [key, factory] of [
    ['binary', createBinary],
    ['flatted', createFlatted],
  ]) {
    const codec = factory(targetOf(targetBytes));

    const encode = await benchmarkAsync(async () => {
      await codec.encode(value);
    });

    const encoded = await codec.encode(value);
    await verify(value, encoded.decode());
    const decode = benchmarkSync(encoded.decode);

    row[key] = { encode, decode, size: encoded.length };
  }
  results.push(row);
}

console.log('# Async binary codec benchmark — Blob extras\n');
console.log(`Node ${process.version} on ${process.platform}/${process.arch}`);
console.log(`Cases: ${results.length} | Samples: ${samples} | Target: ${targetMs} ms`);
console.log(`Each codec starts from a fresh ${formatSize(INITIAL_BYTES)} growable target, capped at ${formatSize(MAX_BYTES)}.`);
console.log('Encode includes Blob.arrayBuffer(); decode is synchronous.\n');

console.log('| case | source | binary encode | flatted encode | encode ratio | binary decode | flatted decode | decode ratio | binary size | flatted size |');
console.log('| :-- | --: | --: | --: | --: | --: | --: | --: | --: | --: |');
for (const { name, sourceBytes, binary, flatted } of results) {
  console.log(
    `| ${name} | ${formatSize(sourceBytes)} | ` +
    `${formatTime(binary.encode)} | ${formatTime(flatted.encode)} | ` +
    `${formatFactor(binary.encode / flatted.encode)} | ` +
    `${formatTime(binary.decode)} | ${formatTime(flatted.decode)} | ` +
    `${formatFactor(binary.decode / flatted.decode)} | ` +
    `${formatSize(binary.size)} | ${formatSize(flatted.size)} |`
  );
}
