import { types, Root, Token, Tokens, Group, Range } from './types';
import { writeSetTokens, setChar } from './write-set-tokens';

const reduceStack = (stack: Token[], unicode: boolean): string =>
  stack.map(token => writeToken(token, unicode)).join('');

const createAlternate = (token: Root | Group, unicode: boolean): string => {
  if ('options' in token) {
    return token.options.map(stack => reduceStack(stack, unicode)).join('|');
  } else if ('stack' in token) {
    return reduceStack(token.stack, unicode);
  } else {
    throw new Error(`options or stack must be Root or Group token`);
  }
};

const writeToken = (token: Tokens | Range, unicode: boolean): string => {
  switch (token.type) {
    case types.ROOT:
      return createAlternate(token, unicode);
    case types.CHAR: {
      const c = String.fromCodePoint(token.value);
      // Note that the escaping for characters inside classes is handled
      // in the write-set-tokens module so '-' is not escaped here.
      // A lone ']' is only a syntax error with the `u` or `v` flag.
      return (/[[\\{}$^.|?*+()]/.test(c) || (unicode && c === ']') ? '\\' : '') + c;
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
      return `(${prefix}${createAlternate(token, unicode)})`;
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
      return `${writeToken(token.value, unicode)}${endWith}`;
    }
    case types.RANGE:
      return `${setChar(token.from)}-${setChar(token.to)}`;
    default:
      throw new Error(`Invalid token type ${token}`);
  }
};

/** Reconstructs a regular expression string from a token. */
export const reconstruct = (token: Tokens | Range): string =>
  writeToken(token, token.type === types.ROOT && /[uv]/.test(token.flags ?? ''));
