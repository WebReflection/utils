/** @typedef {import('./index.js').Custom} Custom */
/** @typedef {import('./index.js').Extras} Extras */

const {
  DataTransfer,
  DOMMatrix,
  DOMMatrixReadOnly,
  DOMPoint,
  DOMPointReadOnly,
  DOMQuad,
  DOMRect,
  DOMRectReadOnly,
  File,
  FileList,
  ImageData,
  Map,
  RegExp,
  Set,
} = globalThis;

const no = () => false;
const noop = () => {};

/** @type {[string, Custom][]} */
const available = [];

/**
 * @param {string} name
 * @param {any} Type
 * @param {(value: any) => unknown} to
 * @param {(value: any) => unknown} from
 * @returns {[string, Custom]}
 */
const extra = (name, Type, to, from) => {
  /** @type {[string, Custom]} */
  const entry = Type ?
    [name, { is: value => value instanceof Type, to, from }] :
    [name, { is: no, to: noop, from: noop }];
  if (Type) available.push(entry);
  return entry;
};

/** @type {[string, Custom]} */
export const map = extra('Map', Map,
  value => [.../** @type {Map<unknown, unknown>} */(value).entries()],
  value => new Map(/** @type {Iterable<[unknown, unknown]>} */(value)),
);

/** @type {[string, Custom]} */
export const set = extra('Set', Set,
  value => [.../** @type {Set<unknown>} */(value).values()],
  value => new Set(/** @type {Iterable<unknown>} */(value)),
);

/** @type {[string, Custom]} */
export const file = extra('File', File,
  async value => {
    const file = /** @type {File} */(value);
    return [await file.arrayBuffer(), file.type, file.name, file.lastModified];
  },
  value => {
    const [buffer, type, name, lastModified] =
      /** @type {[ArrayBuffer, string, string, number]} */(value);
    return new File([buffer], name, { type, lastModified });
  },
);

/** @type {[string, Custom]} */
export const blob = extra('Blob', Blob,
  async value => {
    const blob = /** @type {Blob} */(value);
    return [await blob.arrayBuffer(), blob.type];
  },
  value => {
    const [buffer, type] = /** @type {[ArrayBuffer, string]} */(value);
    return new Blob([buffer], { type });
  },
);

/** @type {[string, Custom]} */
export const regexp = extra('RegExp', RegExp,
  value => {
    const re = /** @type {RegExp} */(value);
    return [re.source, re.flags, re.lastIndex];
  },
  value => {
    const [source, flags, lastIndex] =
      /** @type {[string, string, number]} */(value);
    const re = new RegExp(source, flags);
    re.lastIndex = lastIndex;
    return re;
  },
);

/**
 * @param {string} name
 * @param {any} Type
 * @returns {[string, Custom]}
 */
const matrix = (name, Type) => extra(name, Type,
  value => {
    const m = /** @type {any} */(value);
    return m.is2D ?
      [m.a, m.b, m.c, m.d, m.e, m.f] :
      [...m.toFloat64Array()];
  },
  value => new Type(value),
);

/**
 * @param {string} name
 * @param {any} Type
 * @returns {[string, Custom]}
 */
const point = (name, Type) => extra(name, Type,
  value => {
    const p = /** @type {any} */(value);
    return [p.x, p.y, p.z, p.w];
  },
  value => {
    const [x, y, z, w] = /** @type {number[]} */(value);
    return new Type(x, y, z, w);
  },
);

/**
 * @param {string} name
 * @param {any} Type
 * @returns {[string, Custom]}
 */
const rect = (name, Type) => extra(name, Type,
  value => {
    const r = /** @type {any} */(value);
    return [r.x, r.y, r.width, r.height];
  },
  value => {
    const [x, y, width, height] = /** @type {number[]} */(value);
    return new Type(x, y, width, height);
  },
);

/** @type {[string, Custom]} */
export const imageData = extra('ImageData', ImageData,
  value => {
    const image = /** @type {ImageData} */(value);
    return [image.width, image.height, image.data, image.colorSpace];
  },
  value => {
    const [width, height, data, colorSpace] =
      /** @type {[number, number, Uint8ClampedArray, string]} */(value);
    return new ImageData(
      /** @type {Uint8ClampedArray<ArrayBuffer>} */(data),
      width,
      height,
      { colorSpace: /** @type {PredefinedColorSpace} */(colorSpace) },
    );
  },
);

/** @type {[string, Custom]} */
export const domMatrix = matrix('DOMMatrix', DOMMatrix);

/** @type {[string, Custom]} */
export const domMatrixReadOnly = matrix('DOMMatrixReadOnly', DOMMatrixReadOnly);

/** @type {[string, Custom]} */
export const domPoint = point('DOMPoint', DOMPoint);

/** @type {[string, Custom]} */
export const domPointReadOnly = point('DOMPointReadOnly', DOMPointReadOnly);

/** @type {[string, Custom]} */
export const domRect = rect('DOMRect', DOMRect);

/** @type {[string, Custom]} */
export const domRectReadOnly = rect('DOMRectReadOnly', DOMRectReadOnly);

/** @type {[string, Custom]} */
export const domQuad = extra('DOMQuad', DOMQuad,
  value => {
    const q = /** @type {DOMQuad} */(value);
    return [q.p1, q.p2, q.p3, q.p4].map(p => [p.x, p.y, p.z, p.w]);
  },
  value => new DOMQuad(
    .../** @type {number[][]} */(value).map(
      p => new DOMPoint(p[0], p[1], p[2], p[3])
    )
  ),
);

/** @type {[string, Custom]} */
export const fileList = extra(
  'FileList',
  FileList,
  async value => Promise.all(
    [.../** @type {FileList} */(value)].map(async file => [
      await file.arrayBuffer(),
      file.type,
      file.name,
      file.lastModified,
    ])
  ),
  value => {
    const transfer = new DataTransfer;
    for (const [buffer, type, name, lastModified] of
      /** @type {[ArrayBuffer, string, string, number][]} */(value)) {
      transfer.items.add(new File([buffer], name, { type, lastModified }));
    }
    return transfer.files;
  },
);

/** @type {Extras} */
export default available;
