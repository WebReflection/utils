import { type } from '../error.js';
import { BIGINT, FALSE, NULL, NUMBER, STRING, TRUE, encodeValue } from './utils.js';

import { encode as encodeBigInt, decode as decodeBigInt } from './bigint.js';
import { encode as encodeNumber, decode as decodeNumber } from './number.js';
import { encode as encodeString, decode as decodeString } from './string.js';

export const encode = (value, dataView, index = 0) => {
  switch (typeof value) {
    case 'number': return encodeNumber(value, index, dataView);
    case 'string': return encodeString(value, index, dataView);
    case 'boolean': return encodeValue(value ? TRUE : FALSE, index, dataView);
    case 'bigint': return encodeBigInt(value, index, dataView);
    case 'object': {
      if (!value) return encodeValue(NULL, index, dataView);
      type(`Unsupported object at byte ${index}`);
    }
    default: type(`Unsupported value at byte ${index}`);
  }
};

export const decode = (value, index = 0, dataView) => {
  switch (value?.[index]) {
    case FALSE: return false;
    case TRUE: return true;
    case NULL: return null;
    case NUMBER: return decodeNumber(value, index, dataView);
    case BIGINT: return decodeBigInt(value, index, dataView);
    case STRING: return decodeString(value, index);
    default: type(`Unknown binary kind at byte ${index}`);
  }
};
