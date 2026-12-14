/** @typedef {import('./index.js').Custom} Custom */
/** @typedef {import('./index.js').Extras} Extras */

const { Map, Set } = globalThis;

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

/** @type {Extras} */
export default [map, set, blob];
