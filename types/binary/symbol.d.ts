export type Encoder = import('./utils.js').Encoder;
export type Decoder = import('./utils.js').Decoder;
/**
 * Encode a symbol entry as a SYMBOL kind byte followed by the string encoding
 * of its portable representation.
 * @param {Encoder} context
 * @param {symbol} value
 * @returns {void}
 */
export declare const encode: (context: Encoder, value: symbol) => void;
/**
 * Decode a symbol entry at the current context index.
 * @param {Decoder} context
 * @returns {symbol}
 */
export declare const decode: (context: Decoder) => symbol;
