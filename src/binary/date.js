import { DATE } from './utils.js';
import { decode as decodeNumber, encode as encodeNumber } from './number.js';

/** @typedef {import('./utils.js').Encoder} Encoder */
/** @typedef {import('./utils.js').Decoder} Decoder */

const { Date } = globalThis;

/**
 * Encode a native `Date` entry as `[DATE][number milliseconds]`.
 * @param {Encoder} context
 * @param {Date} value
 * @returns {void}
 */
export const encode = (context, value) => encodeNumber(context, value.getTime(), DATE);

/**
 * Decode a native `Date` entry at the current context index.
 * @param {Decoder} context
 * @returns {Date}
 */
export const decode = (context) => new Date(decodeNumber(context));
