import bound from './bound/index.js';

export const encoder = new TextEncoder;
export const decoder = new TextDecoder;

export const { encode, encodeInto } = bound(encoder);
export const { decode } = bound(decoder);

/**
 * UTF-8 byte length of a string, without allocating the encoded bytes.
 * For long strings `encode(value).length` is faster, but allocates.
 * @param {string} value
 * @returns {number}
 */
export const bytesLength = (value) => {
  // every UTF-16 code unit is at least one UTF-8 byte
  let length = value.length, l = length;
  for (let i = 0; i < l; i++) {
    const c = value.charCodeAt(i);
    if (c < 0x80) continue;
    if (c < 0x800) length += 1;
    else if (c >= 0xD800 && c <= 0xDFFF) {
      // any surrogate costs two extra bytes; a valid pair also skips its low half
      length += 2;
      if (c < 0xDC00) {
        const d = value.charCodeAt(i + 1);
        if (d >= 0xDC00 && d <= 0xDFFF) i++;
      }
    }
    else length += 2;
  }
  return length;
};
