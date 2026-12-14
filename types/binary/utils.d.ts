export type Decoder = {
    data: DataView;
    view: Uint8Array;
    index: number;
    /**
     * strings must be copied before decoding
     */
    copy: boolean;
};
export type Encoder = {
    data: DataView;
    view: Uint8Array;
    index: number;
    /**
     * strings must be copied before encoding
     */
    copy: boolean;
    grow: (end: number) => boolean;
};
/**
 * @typedef {Object} Decoder
 * @property {DataView} data
 * @property {Uint8Array} view
 * @property {number} index
 * @property {boolean} copy strings must be copied before decoding
 */
/**
 * @typedef {Object} Encoder
 * @property {DataView} data
 * @property {Uint8Array} view
 * @property {number} index
 * @property {boolean} copy strings must be copied before encoding
 * @property {(end: number) => boolean} grow
 */
/**
 * Create the shared context used by every binary codec.
 *
 * Resize-ability and the maximum byte length are resolved once per instance;
 * `grow` only checks that `end` fits and, when needed, resizes the buffer.
 * @param {ArrayBufferLike} buffer
 * @param {number} byteOffset
 * @returns {Encoder}
 */
export declare const createContext: (buffer: ArrayBufferLike, byteOffset: number) => Encoder;
/**
 * Return a `DataView` bounded to the passed view.
 * @param {Uint8Array} view
 * @returns {DataView}
 */
export declare const data: ({ buffer, byteOffset, byteLength }: Uint8Array) => DataView;
/**
 * Valid length/size: a non-negative integer number.
 * @param {number|undefined} value
 * @returns {boolean}
 */
export declare const isLength: (value: number | undefined) => boolean;
/**
 * Return a `Uint8Array` view of the encoded bytes.
 * @param {{ data: DataView }} context
 * @param {number} offset relative to the context view
 * @param {number} length
 * @returns {Uint8Array}
 */
export declare const view: ({ data: { buffer, byteOffset } }: {
    data: DataView;
}, offset: number, length: number) => Uint8Array;
/**
 * Write a single kind byte at the current context index.
 * @param {Encoder} context
 * @param {number} kind
 * @returns {void}
 */
export declare const writeKind: (context: Encoder, kind: number) => void;
