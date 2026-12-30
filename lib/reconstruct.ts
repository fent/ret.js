import { types, Root, Token, Tokens, Group, Range } from './types';
import { writeSetTokens, setChar, UnicodeMode } from './write-set-tokens';

const reduceStack = (stack: Token[], unicodeMode: UnicodeMode): string => {
  let str = '';
  for (let i = 0; i < stack.length; i++) {
    str += writeToken(stack[i], unicodeMode);
  }
  return str;
};

const createAlternate = (token: Root | Group, unicodeMode: UnicodeMode): string => {
  if ('options' in token) {
    let str = '';
    for (let i = 0; i < token.options.length; i++) {
      if (i > 0) {
        str += '|';
      }
      str += reduceStack(token.options[i], unicodeMode);
    }
    return str;
  } else if ('stack' in token) {
    return reduceStack(token.stack, unicodeMode);
  } else {
    throw new Error(`options or stack must be Root or Group token`);
  }
};

const writeToken = (token: Tokens | Range, unicodeMode: UnicodeMode): string => {
  switch (token.type) {
    case types.ROOT:
      return createAlternate(token, unicodeMode);
    case types.CHAR: {
      const c = String.fromCodePoint(token.value);
      // Note that the escaping for characters inside classes is handled
      // in the write-set-tokens module so '-' is not escaped here.
      // A lone ']' is only a syntax error with the `u` or `v` flag.
      return (/[[\\{}$^.|?*+()]/.test(c) || (!!unicodeMode && c === ']') ? '\\' : '') + c;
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
      return writeSetTokens(token, false, unicodeMode);
    case types.UNICODE_PROPERTY:
      return `\\${token.not ? 'P' : 'p'}{${token.value}}`;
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
      return `(${prefix}${createAlternate(token, unicodeMode)})`;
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
      return `${writeToken(token.value, unicodeMode)}${endWith}`;
    }
    case types.RANGE:
      return `${setChar(token.from, unicodeMode)}-${setChar(token.to, unicodeMode)}`;
    default:
      throw new Error(`Invalid token type ${token}`);
  }
};

/** Reconstructs a regular expression string from a token. */
export const reconstruct = (token: Tokens | Range): string => {
  const flags = (token.type === types.ROOT && token.flags) || '';
  const unicodeMode = flags.includes('v') ? 'v' : flags.includes('u') ? 'u' : '';
  return writeToken(token, unicodeMode);
};
