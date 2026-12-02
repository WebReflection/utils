export declare const encoder: TextEncoder;
export declare const decoder: TextDecoder;
export declare const encode: (input?: string) => Uint8Array<ArrayBuffer>, encodeInto: (source: string, destination: Uint8Array<ArrayBufferLike>) => TextEncoderEncodeIntoResult;
export declare const decode: (input?: AllowSharedBufferSource, options?: TextDecodeOptions) => string;
/**
 * UTF-8 byte length of a string, without allocating the encoded bytes.
 * For long strings `encode(value).length` is faster, but allocates.
 * @param {string} value
 * @returns {number}
 */
export declare const bytesLength: (value: string) => number;
