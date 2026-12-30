import { types, Root, Token, Tokens, Group, Range } from './types';
import { writeSetTokens, setChar } from './write-set-tokens';

const reduceStack = (stack: Token[]): string => stack.map((token, i) => {
  const str = reconstruct(token);
  // A digit right after a reference would be read as part of its number,
  // so `\1` and then `0` is written as `\1\x30` instead of `\10`.
  return i > 0 && stack[i - 1].type === types.REFERENCE && /^\d/.test(str) ?
    `\\x${str.charCodeAt(0).toString(16)}${str.slice(1)}` :
    str;
}).join('');

const createAlternate = (token: Root | Group): string => {
  if ('options' in token) {
    return token.options.map(reduceStack).join('|');
  } else if ('stack' in token) {
    return reduceStack(token.stack);
  } else {
    throw new Error(`options or stack must be Root or Group token`);
  }
};

/** Reconstructs a regular expression string from a token. */
export const reconstruct = (token: Tokens | Range): string => {
  switch (token.type) {
    case types.ROOT:
      return createAlternate(token);
    case types.CHAR: {
      const c = String.fromCodePoint(token.value);
      // Note that the escaping for characters inside classes is handled
      // in the write-set-tokens module so '-' and ']' are not escaped here
      return (/[[\\{}$^.|?*+()]/.test(c) ? '\\' : '') + c;
    }
    case types.POSITION:
      if (token.value === '^' || token.value === '$') {
        return token.value;
      } else {
        return `\\${token.value}`;
      }
    case types.REFERENCE:
      return token.name ? `\\k<${token.name}>` : `\\${token.value}`;
    case types.SET:
      return writeSetTokens(token);
    case types.GROUP: {
      let modifier = '';
      if (token.modifier) {
        const properties = ['ignoreCase', 'multiline', 'dotAll'] as const;
        let enabled = '';
        let disabled = '';
        properties.forEach((property, index) => {
          if (token.modifier[property] === true) {
            enabled += 'ims'[index];
          } else if (token.modifier[property] === false) {
            disabled += 'ims'[index];
          }
        });
        modifier = enabled + (disabled ? `-${disabled}` : '');
      }
      const lookaround = token.lookBehind ? '?<' : '?';
      const prefix =
        token.name ? `?<${token.name}>` :
          token.remember ? '' :
            token.followedBy ? `${lookaround}=` :
              token.notFollowedBy ? `${lookaround}!` :
                modifier ? `?${modifier}:` : '?:';
      return `(${prefix}${createAlternate(token)})`;
    }
    case types.REPETITION: {
      const { min, max } = token;
      let endWith;
      if (min === 0 && max === 1) {
        endWith = '?';
      } else if (min === 1 && max === Infinity) {
        endWith = '+';
      } else if (min === 0 && max === Infinity) {
        endWith = '*';
      } else if (max === Infinity) {
        endWith = `{${min},}`;
      } else if (min === max) {
        endWith = `{${min}}`;
      } else {
        endWith = `{${min},${max}}`;
      }
      if (token.lazy) {
        endWith += '?';
      }
      return `${reconstruct(token.value)}${endWith}`;
    }
    case types.RANGE:
      return `${setChar(token.from)}-${setChar(token.to)}`;
    default:
      throw new Error(`Invalid token type ${token}`);
  }
};
