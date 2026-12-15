/** @typedef {import('./index.js').Custom} Custom */
/** @typedef {import('./index.js').Extras} Extras */

const { File, Map, RegExp, Set } = globalThis;

/** @type {[string, Custom]} */
export const map = ['Map', {
  is: value => value instanceof Map,
  to: value => [.../** @type {Map<unknown, unknown>} */(value).entries()],
  from: value => new Map(/** @type {Iterable<[unknown, unknown]>} */(value)),
}];

/** @type {[string, Custom]} */
export const set = ['Set', {
  is: value => value instanceof Set,
  to: value => [.../** @type {Set<unknown>} */(value).values()],
  from: value => new Set(/** @type {Iterable<unknown>} */(value)),
}];

/** @type {[string, Custom]} */
export const blob = ['Blob', {
  is: value => value instanceof Blob,
  to: async value => {
    const blob = /** @type {Blob} */(value);
    return [await blob.arrayBuffer(), blob.type];
  },
  from: value => {
    const [buffer, type] = /** @type {[ArrayBuffer, string]} */(value);
    return new Blob([buffer], { type });
  },
}];

/** @type {[string, Custom]} */
export const file = ['File', {
  is: value => value instanceof File,
  to: async value => {
    const file = /** @type {File} */(value);
    return [await file.arrayBuffer(), file.type, file.name, file.lastModified];
  },
  from: value => {
    const [buffer, type, name, lastModified] =
      /** @type {[ArrayBuffer, string, string, number]} */(value);
    return new File([buffer], name, { type, lastModified });
  },
}];

/** @type {[string, Custom]} */
export const regexp = ['RegExp', {
  is: value => value instanceof RegExp,
  to: value => {
    const re = /** @type {RegExp} */(value);
    return [re.source, re.flags, re.lastIndex];
  },
  from: value => {
    const [source, flags, lastIndex] =
      /** @type {[string, string, number]} */(value);
    const re = new RegExp(source, flags);
    re.lastIndex = lastIndex;
    return re;
  },
}];

/** @type {Extras} */
export default [map, set, file, blob, regexp];
