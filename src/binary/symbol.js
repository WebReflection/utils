import { type } from '../error.js';
import { SYMBOL } from './utils.js';
import { encode as encodeString, decode as decodeString } from './string.js';

/** @typedef {import('./utils.js').Encoder} Encoder */
/** @typedef {import('./utils.js').Decoder} Decoder */

const { String, Symbol } = globalThis;

/** @type {Map<symbol, string>} */
const symbols = new Map(
  Reflect.ownKeys(Symbol)
    .filter(key => typeof /** @type {any} */ (Symbol)[key] === 'symbol')
    .map(key => [
      /** @type {symbol} */ (/** @type {any} */ (Symbol)[key]),
      `@${String(key)}`,
    ])
);

/**
 * @param {symbol} value
 * @param {string|undefined} description
 * @returns {string}
 */
const asSymbol = (value, description) => (
  description == null ? '?' :
  (Symbol.keyFor(value) == null ? `!${description}` : `#${description}`)
);

/**
 * @param {string} name
 * @returns {symbol}
 */
const fromSymbol = name => {
  switch (name[0]) {
    case '@': {
      const value = /** @type {any} */ (Symbol)[name.slice(1)];
      if (typeof value !== 'symbol')
        type(`Invalid symbol "${name.slice(1)}"`);
      return value;
    }
    case '#': return Symbol.for(name.slice(1));
    case '!': return Symbol(name.slice(1));
    case '?':
      if (name.length === 1) return Symbol();
  }
  return type(`Invalid symbol "${name}"`);
};

/**
 * @param {symbol} value
 * @returns {string}
 */
const toSymbol = value => symbols.get(value) || asSymbol(value, value.description);

/**
 * Encode a symbol entry as a SYMBOL kind byte followed by the string encoding
 * of its portable representation.
 * @param {Encoder} context
 * @param {symbol} value
 * @returns {void}
 */
export const encode = (context, value) => encodeString(context, toSymbol(value), SYMBOL);

/**
 * Decode a symbol entry at the current context index.
 * @param {Decoder} context
 * @returns {symbol}
 */
export const decode = (context) => fromSymbol(decodeString(context));
