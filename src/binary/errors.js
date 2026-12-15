import { invalid } from './utils.js';

const {
  AggregateError,
  DOMException,
  Error,
  EvalError,
  RangeError,
  ReferenceError,
  SyntaxError,
  TypeError,
  URIError,
} = globalThis;

const errorTypes = [
  Error,
  EvalError,
  RangeError,
  ReferenceError,
  SyntaxError,
  TypeError,
  URIError,
  AggregateError,
  DOMException,
];

/** @type {Map<any, number>} */
const errorIds = new Map(errorTypes.map((Type, id) => [Type, id]));

export const aggregateErrorId = 7;

/**
 * @param {Error} value
 * @returns {number}
 */
export const errorId = value => errorIds.get(value.constructor) ?? 0;

/**
 * @param {number} id
 * @param {unknown} name
 * @param {unknown} message
 * @param {unknown} stack
 * @param {number} offset
 * @returns {Error}
 */
export const createError = (id, name, message, stack, offset) => {
  const ErrorType = /** @type {any} */ (errorTypes[id]);
  if (!ErrorType) invalid('error type', offset);
  if (
    typeof name !== 'string' ||
    typeof message !== 'string' ||
    (stack !== null && typeof stack !== 'string')
  )
    invalid('error detail', offset);

  const errorName = /** @type {string} */ (name);
  const errorMessage = /** @type {string} */ (message);
  const errorStack = /** @type {string|null} */ (stack);
  /** @type {any} */
  let error;
  if (id === aggregateErrorId)
    error = new AggregateError([], errorMessage);
  else if (ErrorType === DOMException)
    error = new DOMException(errorMessage, errorName);
  else {
    error = new ErrorType(errorMessage);
    if (error.name !== errorName) error.name = errorName;
  }
  if (errorStack !== null) error.stack = errorStack;
  return error;
};
