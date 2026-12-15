export type Encoder = import('./utils.js').Encoder;
export type Decoder = import('./utils.js').Decoder;
/**
 * Encode a string entry as a kind byte, number encoding of the utf8 byte length
 * and utf8 bytes. Short ASCII strings are written directly. Longer strings are
 * encoded once with `TextEncoder#encodeInto` after optimistically reserving
 * `value.length * 3` bytes. When native codecs reject the target buffer, the
 * UTF-8 bytes are encoded into a temporary `ArrayBuffer` and copied over.
 * @param {Encoder} context
 * @param {string} value
 * @param {number} [kind=STRING] leading kind byte
 * @returns {void}
 */
export declare const encode: (context: Encoder, value: string, kind?: number) => void;
/**
 * Decode a string entry with its kind byte, encoded as
 * a number encoding of the utf8 byte length + utf8 bytes.
 * Throws TypeError/RangeError when invalid or truncated. When native codecs
 * reject the backing buffer, the string bytes are copied before decoding.
 * @param {Decoder} context
 * @returns {string}
 */
export declare const decode: (context: Decoder) => string;
