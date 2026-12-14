export type Encoder = import('./utils.js').Encoder;
export type Decoder = import('./utils.js').Decoder;
/**
 * Encode a native `Date` entry as `[DATE][number milliseconds]`.
 * @param {Encoder} context
 * @param {Date} value
 * @returns {void}
 */
export declare const encode: (context: Encoder, value: Date) => void;
/**
 * Decode a native `Date` entry at the current context index.
 * @param {Decoder} context
 * @returns {Date}
 */
export declare const decode: (context: Decoder) => Date;
