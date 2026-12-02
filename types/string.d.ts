/**
 * Split via RegExp and yield each chunk around the split.
 * Useful to avoid bloating long content into an array to then
 * search via `includes(content)` or loop it over again.
 * @param {string} content
 * @param {RegExp} re
 * @returns
 */
export declare function split(content: string, re?: RegExp): Generator<string, void, unknown>;
/**
 * Encode a string as number.typed(utf8 byte length) + utf8 bytes.
 * Without a dataView returns a fresh Uint8Array; with one writes into it
 * and returns the bytes written. Short ASCII strings are copied directly and,
 * for those, a resizable/growable buffer is grown to the exact size.
 * @param {string} value
 * @param {number} [byteOffset=0] only used when a dataView is provided
 * @param {DataView} [dataView] target for the encoded bytes
 * @returns {Uint8Array|number|undefined}
 */
export declare const typed: (value: string, byteOffset?: number, dataView?: DataView) => Uint8Array | number | undefined;
/**
 * Decode a string encoded as number.typed(utf8 byte length) + utf8 bytes.
 * Returns undefined when `details` is invalid or truncated.
 * Pass `details(value, byteOffset)` to avoid parsing the length twice.
 * @param {Uint8Array} value
 * @param {number} [byteOffset=0]
 * @param {StringDetails} [info]
 * @returns {string|undefined}
 */
export declare const untyped: (value: Uint8Array, byteOffset?: number, info?: StringDetails) => string | undefined;
export type StringDetails = {
    /**
     * the actual length in bytes of the string
     */
    length: number;
    /**
     * the size in bytes of the length prefix
     */
    prefix: number;
    /**
     * the total encoded size (prefix + payload)
     */
    size: number;
};
/**
 * @typedef {Object} StringDetails
 * @property {number} length the actual length in bytes of the string
 * @property {number} prefix the size in bytes of the length prefix
 * @property {number} size the total encoded size (prefix + payload)
 */
/**
 * Encoded details of the string entry at `byteOffset`, undefined when invalid.
 * Use `size` to advance a cursor after `untyped`; DataView.byteOffset is read-only.
 * @param {Uint8Array} value
 * @param {number} [byteOffset=0]
 * @returns {StringDetails|undefined}
 */
export declare const details: (value: Uint8Array, byteOffset?: number) => StringDetails | undefined;
