import { error, range, syntax, type } from '../src/error.js';

const assert = console.assert;

const check = (thrower, Type) => {
  try {
    thrower('boom');
    assert(false, `${Type.name} was not thrown`);
  }
  catch (thrown) {
    assert(thrown.constructor === Type, `expected ${Type.name}`);
    assert(thrown.message === 'boom', `expected boom, got ${thrown.message}`);
  }
};

check(error, Error);
check(syntax, SyntaxError);
check(range, RangeError);
check(type, TypeError);
