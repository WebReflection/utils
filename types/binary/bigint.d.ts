export type Encoder = import('./utils.js').Encoder;
export type Decoder = import('./utils.js').Decoder;
/**
 * Encode a bigint entry as a kind byte plus a tag byte and payload:
 * BigUint64/BigInt64 when it fits, otherwise packed raw bytes.
 * @param {Encoder} context
 * @param {bigint} value
 * @returns {void}
 */
export declare const encode: (context: Encoder, value: bigint) => void;
/**
 * Decode a bigint entry with its kind byte at the current context index.
 * Throws TypeError for an unknown tag and RangeError when malformed or
 * truncated.
 * @param {Decoder} context
 * @returns {bigint}
 */
export declare const decode: (context: Decoder) => bigint;
