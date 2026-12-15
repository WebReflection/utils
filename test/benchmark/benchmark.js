import binary from '../../src/binary/index.js';
import { cases } from './cases.js';
import { INITIAL_BYTES, MAX_BYTES, codecs } from './codecs.js';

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
const scale = option('scale', quick ? 'small' : 'all');
const caseFilter = option('case', '');
const codecFilter = option('codec', '');
const targetNs = targetMs * 1e6;
const MAX_ITERATIONS = 1e6;
// direct string writers reserve up to 3x their UTF-16 length
const TARGET_HEADROOM = 4;

const selectedCases = cases.filter(test => (
  (scale === 'all' || test.scale === scale) &&
  test.name.includes(caseFilter)
));
const selectedCodecs = codecs.filter(codec => (
  codec.name.toLowerCase().includes(codecFilter.toLowerCase()) ||
  codec.short.toLowerCase().includes(codecFilter.toLowerCase())
));
const binarySelected = selectedCodecs.some(codec => codec.name === 'utils/binary');

if (!selectedCases.length) {
  console.error(`No cases match scale "${scale}" and filter "${caseFilter}".`);
  process.exit(1);
}

if (!selectedCodecs.length) {
  console.error(`No codecs match "${codecFilter}".`);
  process.exit(1);
}

const now = () => Number(process.hrtime.bigint());
const median = values => values.slice().sort((a, b) => a - b)[values.length >> 1];

const time = (fn, iterations) => {
  const start = now();
  for (let i = 0; i < iterations; i++) fn();
  return now() - start;
};

const calibrate = fn => {
  let iterations = 1;
  while (iterations < MAX_ITERATIONS) {
    if (time(fn, iterations) >= targetNs) return iterations;
    iterations *= 2;
  }
  return MAX_ITERATIONS;
};

const benchmark = fn => {
  for (let i = 0; i < 2; i++) fn();
  const iterations = calibrate(fn);
  const results = [];
  for (let i = 0; i < samples; i++) {
    global.gc?.();
    results.push(time(fn, iterations) / iterations);
  }
  return median(results);
};

const supports = (codec, requirements = {}) => (
  Object.entries(requirements).every(([key, required]) => !required || codec.supports[key])
);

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
const minBy = (entries, key) => entries.reduce((best, entry) => (
  entry[key] < best[key] ? entry : best
));

const bufferOf = kind => kind === 'sab' ?
  new SharedArrayBuffer(INITIAL_BYTES, { maxByteLength: MAX_BYTES }) :
  new ArrayBuffer(INITIAL_BYTES, { maxByteLength: MAX_BYTES });

const coldProbe = (kind, test) => {
  const start = now();
  const buffer = bufferOf(kind);
  const codec = binary(buffer, 0);
  const bytes = codec.encode(test.value);
  const cold = now() - start;
  test.verify(codec.decode(bytes));
  return { buffer, cold };
};

const benchmarkInstance = (codec, test) => {
  let length = codec.encode(test.value);
  let decoded = codec.decode(length);
  test.verify(decoded);

  const encode = benchmark(() => {
    length = codec.encode(test.value);
  });

  decoded = codec.decode(length);
  test.verify(decoded);

  const decode = benchmark(() => {
    decoded = codec.decode(length);
  });

  test.verify(decoded);

  return { encode, decode, total: encode + decode, size: length };
};

const failures = [];
const results = [];

// Scratch target used only to measure each codec's encoded length.
// The measured per-case target below is not pre-grown to this size.
const measureBuffer = new SharedArrayBuffer(MAX_BYTES, { maxByteLength: MAX_BYTES });
const measureView = new Uint8Array(measureBuffer);

for (const test of selectedCases) {
  const sabProbes = Array.from({ length: 3 }, () => coldProbe('sab', test));
  const coldSab = median(sabProbes.map(({ cold }) => cold));
  const coldSabCapacity = sabProbes[0].buffer.byteLength;

  // Measure against a preallocated target large enough for every participant.
  let maxLength = 0;
  for (const codec of selectedCodecs) {
    if (!supports(codec, test.requires)) continue;
    try {
      const instance = codec.create(measureBuffer, measureView);
      maxLength = Math.max(maxLength, instance.encode(test.value));
    }
    catch (error) {
      failures.push({ test, codec, error });
    }
  }

  const targetLength = Math.min(
    MAX_BYTES,
    Math.max(INITIAL_BYTES, maxLength * TARGET_HEADROOM)
  );
  const sabBuffer = new SharedArrayBuffer(targetLength);
  const sabView = new Uint8Array(sabBuffer);

  const abProbes = binarySelected ?
    Array.from({ length: 3 }, () => coldProbe('ab', test)) :
    [];
  const coldAb = abProbes.length ?
    median(abProbes.map(({ cold }) => cold)) :
    0;
  const coldAbCapacity = abProbes[0]?.buffer.byteLength;
  const abBuffer = abProbes.length ? new ArrayBuffer(targetLength) : null;

  const entries = [];

  for (const codec of selectedCodecs) {
    if (!supports(codec, test.requires)) continue;

    try {
      const instance = codec.create(sabBuffer, sabView);
      entries.push({ codec, ...benchmarkInstance(instance, test) });
    }
    catch (error) {
      failures.push({ test, codec, error });
    }
  }

  let ab = null;
  if (abBuffer) {
    try {
      const abView = new Uint8Array(abBuffer);
      const instance = binary(abBuffer, 0);
      const result = benchmarkInstance({
        encode: value => instance.encode(value).byteLength,
        decode: length => instance.decode(abView.subarray(0, length)),
      }, test);
      ab = {
        ...result,
        capacity: abBuffer.byteLength,
        cold: coldAb,
        coldCapacity: coldAbCapacity,
      };
    }
    catch (error) {
      failures.push({
        test,
        codec: { name: 'utils/binary (ArrayBuffer)' },
        error,
      });
    }
  }

  if (entries.length) {
    results.push({
      test,
      entries,
      sab: {
        capacity: sabBuffer.byteLength,
        cold: coldSab,
        coldCapacity: coldSabCapacity,
      },
      ab,
    });
  }
}

if (!results.length) {
  console.error('No codec could round-trip any selected case.');
  process.exit(1);
}

const totalWinners = new Map;
const encodeWinners = new Map;
const decodeWinners = new Map;
const sizeWinners = new Map;
const scoreboard = new Map(selectedCodecs.map(codec => [
  codec,
  { total: 0, encode: 0, decode: 0, size: 0, logs: [] },
]));

for (const { entries } of results) {
  const total = minBy(entries, 'total');
  const encode = minBy(entries, 'encode');
  const decode = minBy(entries, 'decode');
  const size = minBy(entries, 'size');

  totalWinners.set(total.codec, (totalWinners.get(total.codec) || 0) + 1);
  encodeWinners.set(encode.codec, (encodeWinners.get(encode.codec) || 0) + 1);
  decodeWinners.set(decode.codec, (decodeWinners.get(decode.codec) || 0) + 1);
  sizeWinners.set(size.codec, (sizeWinners.get(size.codec) || 0) + 1);

  for (const entry of entries) {
    const score = scoreboard.get(entry.codec);
    score.total += 1;
    score.logs.push(Math.log(entry.total / total.total));
  }
}

console.log('# Binary codec benchmark — preallocated target\n');
console.log(`Node ${process.version} on ${process.platform}/${process.arch}`);
console.log(`Cases: ${results.length} | Codecs: ${selectedCodecs.length} | Samples: ${samples} | Target: ${targetMs} ms`);
console.log(`Scale: ${scale}${caseFilter ? ` | Case filter: ${caseFilter}` : ''}${codecFilter ? ` | Codec filter: ${codecFilter}` : ''}`);
console.log(`Timed cases use a preallocated SharedArrayBuffer with ${TARGET_HEADROOM}x the largest payload, a ${formatSize(INITIAL_BYTES)} minimum and a ${formatSize(MAX_BYTES)} cap.`);
console.log('The headroom lets direct writers cover their worst-case reservation without measuring growth.');
console.log('`growable` means the codec can write and grow a target directly, `preallocated` writes directly but needs capacity, `copy` allocates then copies into it.');
console.log('Decoders always read from the shared buffer. First-message growth from a fresh 1 KiB target is reported separately.\n');

console.log('## Case winners\n');
console.log('| case | scale | n | total | runner-up | encode | decode | size |');
console.log('| :-- | :-- | --: | :-- | :-- | :-- | :-- | :-- |');

for (const { test, entries } of results) {
  const total = minBy(entries, 'total');
  const encode = minBy(entries, 'encode');
  const decode = minBy(entries, 'decode');
  const size = minBy(entries, 'size');
  const runnerUp = entries
    .filter(entry => entry !== total)
    .sort((a, b) => a.total - b.total)[0];

  console.log(
    `| ${test.name} | ${test.scale} | ${entries.length} | ` +
    `**${total.codec.short}** ${formatTime(total.total)} | ` +
    (runnerUp ? `${runnerUp.codec.short} ${formatFactor(runnerUp.total / total.total)} | ` : '— | ') +
    `${encode.codec.short} ${formatTime(encode.encode)} | ` +
    `${decode.codec.short} ${formatTime(decode.decode)} | ` +
    `${size.codec.short} ${formatSize(size.size)} |`
  );
}

console.log('\n## Codec scoreboard\n');
console.log('Ranked by case coverage, then geometric mean relative to each case winner.\n');
console.log('| # | codec | total wins | encode wins | decode wins | size wins | coverage | geo mean |');
console.log('| --: | :-- | --: | --: | --: | --: | --: | --: |');

const ranking = [...scoreboard.entries()]
  .map(([codec, score]) => ({
    codec,
    score,
    coverage: score.total / results.length,
    geo: score.logs.length ?
      Math.exp(score.logs.reduce((total, value) => total + value, 0) / score.logs.length) :
      Infinity,
  }))
  .sort((a, b) => (
    b.coverage - a.coverage ||
    a.geo - b.geo ||
    b.score.total - a.score.total
  ));

ranking.forEach(({ codec, score, coverage, geo }, index) => {
  console.log(
    `| ${index + 1} | ${codec.name} | ` +
    `${totalWinners.get(codec) || 0} | ` +
    `${encodeWinners.get(codec) || 0} | ` +
    `${decodeWinners.get(codec) || 0} | ` +
    `${sizeWinners.get(codec) || 0} | ` +
    `${(coverage * 100).toFixed(0)}% (${score.total}/${results.length}) | ` +
    `${Number.isFinite(geo) ? formatFactor(geo) : '—'} |`
  );
});

const fullCoverage = ranking.filter(({ coverage }) => coverage === 1);
if (fullCoverage.length) {
  console.log(
    `\nFull-coverage leader: **${fullCoverage[0].codec.name}** ` +
    `(${formatFactor(fullCoverage[0].geo)} geo mean).`
  );
}

console.log('\n## Total time matrix (encode + decode)\n');
console.log(`* = case winner; — = unsupported or failed.\n`);
console.log(`| case | ${selectedCodecs.map(codec => codec.short).join(' | ')} |`);
console.log(`| :-- | ${selectedCodecs.map(() => '--:').join(' | ')} |`);

for (const { test, entries } of results) {
  const winner = minBy(entries, 'total');
  const byCodec = new Map(entries.map(entry => [entry.codec, entry]));
  console.log(
    `| ${test.name} | ` +
    selectedCodecs.map(codec => {
      const entry = byCodec.get(codec);
      if (!entry) return '—';
      if (entry === winner) return `**${formatTime(entry.total)}***`;
      return `${formatTime(entry.total)} (${formatFactor(entry.total / winner.total)})`;
    }).join(' | ') +
    ' |'
  );
}

if (binarySelected) {
  console.log('\n## utils/binary buffer variants (steady state)\n');
  console.log('| case | SAB total | SAB capacity | AB total | AB capacity | SAB/AB |');
  console.log('| :-- | --: | --: | --: | --: | --: |');
  for (const { test, entries, sab, ab } of results) {
    const entry = entries.find(({ codec }) => codec.name === 'utils/binary');
    if (!entry || !ab) continue;
    console.log(
      `| ${test.name} | ${formatTime(entry.total)} | ${formatSize(sab.capacity)} | ` +
      `${formatTime(ab.total)} | ${formatSize(ab.capacity)} | ` +
      `${formatFactor(entry.total / ab.total)} |`
    );
  }

  console.log('\n## First-message cold path (fresh 1 KiB target, encode + growth)\n');
  console.log('Only `utils/binary` can follow a target that starts small; other rows cannot auto-grow.');
  console.log('\n| case | SAB cold | SAB capacity | AB cold | AB capacity |');
  console.log('| :-- | --: | --: | --: | --: |');
  for (const { test, sab, ab } of results) {
    if (!ab) continue;
    console.log(
      `| ${test.name} | ${formatTime(sab.cold)} | ${formatSize(sab.coldCapacity)} | ` +
      `${formatTime(ab.cold)} | ${formatSize(ab.coldCapacity)} |`
    );
  }
}

console.log('\n## Capabilities\n');
console.log('| codec | shared target | shared refs | bigint | symbols | views |');
console.log('| :-- | :-- | :--: | :--: | :--: | :--: |');
for (const codec of selectedCodecs) {
  console.log(
    `| ${codec.name} | ${codec.target} | ` +
    `${codec.supports.identity ? 'yes' : 'no'} | ` +
    `${codec.supports.bigint ? 'yes' : 'no'} | ` +
    `${codec.supports.symbols ? 'yes' : 'no'} | ` +
    `${codec.supports.views ? 'yes' : 'no'} |`
  );
}

if (failures.length) {
  console.log('\n## Unexpected failures\n');
  for (const { test, codec, error } of failures) {
    console.log(`- \`${test.name}\` / ${codec.name}: ${error.message}`);
  }
}
