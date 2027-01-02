import {
  Group,
  types,
  Root,
  Token,
  Reference,
  Char,
  Position,
  Repetition,
  SetTokens,
  Set,
  UnicodeProperty,
} from './types';
import * as sets from './sets';
import { UnicodeMode } from './write-set-tokens';

type ReferenceEntry =
  | { reference: Reference, stack: Token[], index: number, digits: string, slashIndex: number }
  | { reference: Reference, stack: Token[], index: number, raw: string }
  | { error: SyntaxError };
type ReadResult<T> = { result: T, nextIndex: number };
type MaybeReadResult<T> = ReadResult<T> | null;
type ClassToken = Char | Set | UnicodeProperty;
type EscapedToken = ClassToken | Position | Reference;
type RepetitionBounds = { min: number, max: number };

/**
 * Valid opening characters for capture group names.
 */
const captureGroupFirstChar = /^[a-zA-Z_$]$/i;

/**
 * Valid characters for capture group names.
 */
const captureGroupChars = /^[a-zA-Z0-9_$]$/i;

const unicodePropertyFormat = /^(?:[A-Za-z_]+=)?[A-Za-z0-9_]+$/;
const unicodePropertyCache = new Map<string, boolean>();

const modifierProperties = {
  i: 'ignoreCase',
  m: 'multiline',
  s: 'dotAll',
} as const;

const isModifier = (flag: string): flag is keyof typeof modifierProperties =>
  Object.hasOwn(modifierProperties, flag);

// ASCII '0' (48) through '9' (57).
const isDigitCode = (charCode: number): boolean => charCode >= 48 && charCode <= 57;

// ASCII '0' (48) through '7' (55).
const isOctalCode = (charCode: number): boolean => charCode >= 48 && charCode <= 55;

// ASCII 'A'-'Z' (65-90) and 'a'-'z' (97-122).
const isLetterCode = (charCode: number): boolean =>
  (charCode >= 65 && charCode <= 90) || (charCode >= 97 && charCode <= 122);

// Converts an ASCII hex digit char code to its numeric value (0-15), or -1 if invalid.
const hexValue = (charCode: number): number => {
  // '0'-'9' (48-57) -> 0-9
  if (charCode >= 48 && charCode <= 57) return charCode - 48;
  // 'A'-'F' (65-70) -> 10-15 (65 - 10 = 55)
  if (charCode >= 65 && charCode <= 70) return charCode - 55;
  // 'a'-'f' (97-102) -> 10-15 (97 - 10 = 87)
  if (charCode >= 97 && charCode <= 102) return charCode - 87;
  return -1;
};

const regexpError = (regexpStr: string, message: string): SyntaxError =>
  new SyntaxError(`Invalid regular expression: /${regexpStr}/: ${message}`);

const columnError = (regexpStr: string, message: string, col: number): SyntaxError =>
  regexpError(regexpStr, `${message} at column ${col}`);

const readNumber = (str: string, index: number): MaybeReadResult<number> => {
  if (!isDigitCode(str.charCodeAt(index))) {
    return null;
  }

  let value = 0;
  let nextIndex = index;
  while (nextIndex < str.length && isDigitCode(str.charCodeAt(nextIndex))) {
    // Subtract ASCII '0' (48) to convert digit char code to 0-9.
    value = (value * 10) + (str.charCodeAt(nextIndex) - 48);
    nextIndex++;
  }

  return { result: value, nextIndex };
};

const readHex = (str: string, index: number, length: number): MaybeReadResult<number> => {
  if (index + length > str.length) {
    return null;
  }

  let value = 0;
  for (let i = index; i < index + length; i++) {
    const digitVal = hexValue(str.charCodeAt(i));
    if (digitVal === -1) {
      return null;
    }
    value = (value * 16) + digitVal;
  }

  return { result: value, nextIndex: index + length };
};

// Reads the `{X...}` part of a `\u{X...}` escape: one or more hex digits, at most 0x10FFFF.
const readCodePoint = (str: string, braceIndex: number): MaybeReadResult<number> => {
  let value = 0;
  let nextIndex = braceIndex + 1;
  let digitVal: number;
  while ((digitVal = hexValue(str.charCodeAt(nextIndex))) !== -1) {
    value = (value * 16) + digitVal;
    nextIndex++;
  }

  if (nextIndex === braceIndex + 1 || str[nextIndex] !== '}' || value > 0x10FFFF) {
    return null;
  }

  return { result: value, nextIndex: nextIndex + 1 };
};

// Reads a legacy octal escape like JavaScript does: up to three octal digits,
// as long as the value stays at most `\377` (255). `\400` is `\40` and then `0`.
// https://tc39.es/ecma262/#prod-annexB-LegacyOctalEscapeSequence
const readOctal = (str: string, index: number): ReadResult<number> => {
  let value = 0;
  let nextIndex = index;
  while (nextIndex < index + 3 && isOctalCode(str.charCodeAt(nextIndex))) {
    const nextValue = (value * 8) + (str.charCodeAt(nextIndex) - 48);
    if (nextValue > 255) {
      break;
    }
    value = nextValue;
    nextIndex++;
  }

  return { result: value, nextIndex };
};

const combineSurrogatePair = (high: number, low: number): number =>
  ((high - 0xD800) << 10) + (low - 0xDC00) + 0x10000;

const isHighSurrogate = (code: number): boolean => code >= 0xD800 && code <= 0xDBFF;
const isLowSurrogate = (code: number): boolean => code >= 0xDC00 && code <= 0xDFFF;

const readEscapedChar = (
  str: string,
  slashIndex: number,
  inClass: boolean,
  unicodeMode: UnicodeMode,
): MaybeReadResult<number> => {
  // Octal escapes like `\0`, `\033`, or `\12` inside a class.
  if (isOctalCode(str.charCodeAt(slashIndex + 1))) {
    if (unicodeMode === 'u' && (str[slashIndex + 1] !== '0' || isDigitCode(str.charCodeAt(slashIndex + 2)))) {
      throw columnError(str, inClass ? 'Invalid class escape' : 'Invalid decimal escape', slashIndex);
    }
    return readOctal(str, slashIndex + 1);
  }

  switch (str[slashIndex + 1]) {
    case 'u': {
      if (unicodeMode && str[slashIndex + 2] === '{') {
        const codePoint = readCodePoint(str, slashIndex + 2);
        if (!codePoint) {
          throw columnError(str, 'Invalid Unicode escape', slashIndex);
        }
        return codePoint;
      }
      const hex = readHex(str, slashIndex + 2, 4);
      if (
        unicodeMode &&
        hex &&
        isHighSurrogate(hex.result) &&
        str[hex.nextIndex] === '\\' &&
        str[hex.nextIndex + 1] === 'u'
      ) {
        const low = readHex(str, hex.nextIndex + 2, 4);
        if (low && isLowSurrogate(low.result)) {
          return {
            result: combineSurrogatePair(hex.result, low.result),
            nextIndex: low.nextIndex,
          };
        }
      }
      return hex;
    }

    case 'x':
      return readHex(str, slashIndex + 2, 2);

    // TAB, LF, VT, FF, CR ASCII codes.
    case 't':
      return { result: 9, nextIndex: slashIndex + 2 };

    case 'n':
      return { result: 10, nextIndex: slashIndex + 2 };

    case 'v':
      return { result: 11, nextIndex: slashIndex + 2 };

    case 'f':
      return { result: 12, nextIndex: slashIndex + 2 };

    case 'r':
      return { result: 13, nextIndex: slashIndex + 2 };

    default:
      return null;
  }
};

const readSet = (escapedType: string): Set | null => {
  switch (escapedType) {
    case 'w':
      return sets.words();
    case 'W':
      return sets.notWords();
    case 'd':
      return sets.ints();
    case 'D':
      return sets.notInts();
    case 's':
      return sets.whitespace();
    case 'S':
      return sets.notWhitespace();
    default:
      return null;
  }
};

const isValidUnicodeProperty = (value: string, not: boolean, unicodeMode: 'u' | 'v'): boolean => {
  if (!unicodePropertyFormat.test(value)) {
    return false;
  }
  const escape = not ? 'P' : 'p';
  const cacheKey = `${unicodeMode}:${escape}:${value}`;
  if (unicodePropertyCache.has(cacheKey)) {
    return unicodePropertyCache.get(cacheKey);
  }
  let valid = true;
  try {
    RegExp(`\\${escape}{${value}}`, unicodeMode);
  } catch {
    valid = false;
  }
  unicodePropertyCache.set(cacheKey, valid);
  return valid;
};

const readUnicodeProperty = (
  str: string,
  slashIndex: number,
  unicodeMode: 'u' | 'v',
): ReadResult<UnicodeProperty> => {
  const not = str[slashIndex + 1] === 'P';
  const start = slashIndex + 2;
  const end = str[start] === '{' ? str.indexOf('}', start + 1) : -1;
  const value = end === -1 ? '' : str.slice(start + 1, end);
  if (!isValidUnicodeProperty(value, not, unicodeMode)) {
    throw columnError(str, 'Invalid property name', slashIndex);
  }
  return {
    result: { type: types.UNICODE_PROPERTY, value, not },
    nextIndex: end + 1,
  };
};

const isUnicodeIdentityEscape = (char: string, inClass: boolean): boolean =>
  '^$\\.*+?()[]{}|/'.includes(char) || (inClass && char === '-');

function readEscapedToken(
  str: string,
  slashIndex: number,
  inClass: true,
  unicodeMode: UnicodeMode,
): ReadResult<ClassToken>;
function readEscapedToken(
  str: string,
  slashIndex: number,
  inClass: false,
  unicodeMode: UnicodeMode,
): ReadResult<EscapedToken>;
function readEscapedToken(
  str: string,
  slashIndex: number,
  inClass: boolean,
  unicodeMode: UnicodeMode,
): ReadResult<EscapedToken> {
  const escapedType = str[slashIndex + 1];
  const setToken = readSet(escapedType);
  if (setToken) {
    return { result: setToken, nextIndex: slashIndex + 2 };
  }

  if (unicodeMode && (escapedType === 'p' || escapedType === 'P')) {
    return readUnicodeProperty(str, slashIndex, unicodeMode);
  }

  if (inClass) {
    // Character classes treat \b as backspace (ASCII 8) instead of a word boundary.
    if (escapedType === 'b') {
      return { result: { type: types.CHAR, value: 8 }, nextIndex: slashIndex + 2 };
    }
  } else {
    if (escapedType === 'b' || escapedType === 'B') {
      return {
        result: { type: types.POSITION, value: escapedType },
        nextIndex: slashIndex + 2,
      };
    }

    // Outside character classes, decimal escapes are parsed as references first
    // and only normalized to chars outside u mode if there are not enough capture groups.
    if (escapedType !== '0') {
      const reference = readNumber(str, slashIndex + 1);
      if (reference) {
        return {
          result: { type: types.REFERENCE, value: reference.result },
          nextIndex: reference.nextIndex,
        };
      }
    }
  }

  if (escapedType === 'c') {
    // `\c` and a letter is a control char (`\cJ` is LF).
    // Inside a class outside u mode, a digit or `_` also works.
    const code = str.charCodeAt(slashIndex + 2);
    if (isLetterCode(code) || (unicodeMode !== 'u' && inClass && (isDigitCode(code) || code === 95))) {
      return { result: { type: types.CHAR, value: code % 32 }, nextIndex: slashIndex + 3 };
    }
    if (unicodeMode !== 'u') {
      // Otherwise the backslash is a plain char, and `c` is read again as itself.
      return { result: { type: types.CHAR, value: 92 }, nextIndex: slashIndex + 1 };
    }
    throw columnError(str, 'Invalid Unicode escape', slashIndex);
  }

  const decoded = readEscapedChar(str, slashIndex, inClass, unicodeMode);
  if (unicodeMode === 'u' && !decoded && !isUnicodeIdentityEscape(escapedType, inClass)) {
    throw columnError(str, escapedType === 'u' ? 'Invalid Unicode escape' : 'Invalid escape', slashIndex);
  }
  // Outside u mode, unrecognized or incomplete escapes (e.g. `\a`, `\xZZ`) fall back to the literal character.
  return {
    result: {
      type: types.CHAR,
      value: decoded ? decoded.result : str.charCodeAt(slashIndex + 1),
    },
    nextIndex: decoded ? decoded.nextIndex : slashIndex + 2,
  };
}

const readClassToken = (str: string, index: number, unicodeMode: UnicodeMode): ReadResult<ClassToken> => {
  if (str[index] === '\\') {
    return readEscapedToken(str, index, true, unicodeMode);
  }

  const code = unicodeMode ? str.codePointAt(index) : str.charCodeAt(index);
  return {
    result: { type: types.CHAR, value: code },
    nextIndex: index + (code > 0xFFFF ? 2 : 1),
  };
};

const tokenizeClassAt = (str: string, index: number, unicodeMode: UnicodeMode): [SetTokens, number] => {
  const tokens: SetTokens = [];
  let i = index;

  while (i < str.length) {
    if (str[i] === ']') {
      return [tokens, i + 1];
    }

    // Trailing backslash at end of pattern cannot close the class.
    if (str[i] === '\\' && i + 1 >= str.length) {
      break;
    }

    const first = readClassToken(str, i, unicodeMode);
    if (
      str[first.nextIndex] === '-' &&
      first.nextIndex + 1 < str.length &&
      str[first.nextIndex + 1] !== ']'
    ) {
      // Only char-to-char pairs become ranges; class escapes keep the dash literal.
      // Either way the second atom is used up, so in `[\d-a-z]` the `a` cannot start a range.
      const second = readClassToken(str, first.nextIndex + 1, unicodeMode);
      if (first.result.type === types.CHAR && second.result.type === types.CHAR) {
        if (first.result.value > second.result.value) {
          throw columnError(str, 'Range out of order in character class', first.nextIndex);
        }
        tokens.push({
          type: types.RANGE,
          from: first.result.value,
          to: second.result.value,
        });
      } else {
        tokens.push(first.result, { type: types.CHAR, value: 45 }, second.result);
      }
      i = second.nextIndex;
      continue;
    }

    tokens.push(first.result);
    i = first.nextIndex;
  }

  throw regexpError(str, 'Unterminated character class');
};

const readRepetition = (str: string, index: number): MaybeReadResult<RepetitionBounds> => {
  const min = readNumber(str, index);
  if (!min) {
    return null;
  }

  if (str[min.nextIndex] === '}') {
    return { result: { min: min.result, max: min.result }, nextIndex: min.nextIndex + 1 };
  }

  if (str[min.nextIndex] !== ',') {
    return null;
  }

  // `{n,}` is open-ended, while `{n,m}` requires a second parsed integer.
  if (str[min.nextIndex + 1] === '}') {
    return { result: { min: min.result, max: Infinity }, nextIndex: min.nextIndex + 2 };
  }

  const max = readNumber(str, min.nextIndex + 1);
  if (!max || str[max.nextIndex] !== '}') {
    return null;
  }

  return { result: { min: min.result, max: max.result }, nextIndex: max.nextIndex + 1 };
};

// `^`, `$`, `\b`, `\B` and lookbehinds cannot be repeated.
// A lookahead can, but only without the `u` or `v` flag.
const isRepeatable = (token: Token, unicodeMode: UnicodeMode): boolean =>
  token.type === types.GROUP ?
    !token.lookBehind && !(unicodeMode && (token.followedBy || token.notFollowedBy)) :
    token.type !== types.POSITION;

// Group names accept literal characters, and `\uXXXX` and `\u{X...}` escapes (including `\u003E` for `>`),
// with or without the `u` flag.
const readGroupNameChar = (str: string, index: number): ReadResult<string> => {
  if (str[index] === '\\' && str[index + 1] === 'u') {
    const codePoint = str[index + 2] === '{' ? readCodePoint(str, index + 2) : readHex(str, index + 2, 4);
    if (codePoint) {
      return { result: String.fromCodePoint(codePoint.result), nextIndex: codePoint.nextIndex };
    }
  }
  return { result: str[index], nextIndex: index + 1 };
};

const readGroupName = (str: string, index: number): ReadResult<string> => {
  const first = readGroupNameChar(str, index);
  if (!first.result || !captureGroupFirstChar.test(first.result)) {
    throw columnError(
      str,
      `Invalid capture group name, character '${str[index]}' after '<'`,
      index + 1,
    );
  }

  let name = first.result;
  let i = first.nextIndex;
  while (i < str.length) {
    const next = readGroupNameChar(str, i);
    if (!captureGroupChars.test(next.result)) {
      if (next.result === '>') {
        return { result: name, nextIndex: next.nextIndex };
      }
      break;
    }
    name += next.result;
    i = next.nextIndex;
  }

  throw columnError(
    str,
    `Unclosed capture group name, expected '>', found '${str[i]}'`,
    i + 1,
  );
};

// Defer throwing or resolving `\k` until the end of the pattern: in JS non-`u`/`v`
// mode, `\k` is only a named back-reference (or syntax error) if at least one named
// capturing group exists anywhere in the pattern (including after `\k`); otherwise
// `\k` is a literal `k`.
// In `u` mode, `\k` always starts a named back-reference.
const readNamedReference = (
  str: string,
  index: number,
): ReadResult<Reference> | { error: SyntaxError } => {
  if (str[index + 1] !== '<') {
    return { error: columnError(str, 'Invalid named reference', index) };
  }
  try {
    const parsedName = readGroupName(str, index + 2);
    return {
      result: { type: types.REFERENCE, value: 0, name: parsedName.result },
      nextIndex: parsedName.nextIndex,
    };
  } catch (err) {
    return { error: err as SyntaxError };
  }
};

/**
 * Tokenizes a regular expression (that is currently a string)
 * @param regexpStr String of regular expression to be tokenized
 * @param flags Optional regex flags string (e.g. `'is'`)
 */
export const tokenizer = (regexpStr: string, flags?: string): Root => {
  let i = 0, c: string;
  let start: Root = { type: types.ROOT, stack: [] };
  if (flags) {
    start.flags = flags;
  }

  // Keep track of current clause/group and stack.
  let currentGroup: Group | Root = start;
  let currentStack: Token[] = start.stack;
  let groupStack: (Group | Root)[] = [];
  let dotAll = !!flags?.includes('s');
  let dotAllStack: boolean[] = [];
  const unicodeMode: UnicodeMode = flags?.includes('v') ? 'v' : flags?.includes('u') ? 'u' : '';

  const referenceQueue: ReferenceEntry[] = [];
  let hasNamedGroup = false;
  let groupCount = 0;

  const repeatError = (col: number): SyntaxError =>
    columnError(regexpStr, 'Nothing to repeat', col - 1);

  const pushRepetition = (min: number, max: number, col: number) => {
    if (currentStack.length === 0 || !isRepeatable(currentStack[currentStack.length - 1], unicodeMode)) {
      throw repeatError(col);
    }
    if (min > max) {
      throw columnError(regexpStr, 'Numbers out of order in quantifier', col - 1);
    }

    currentStack.push({
      type: types.REPETITION,
      min,
      max,
      value: currentStack.pop(),
    });
  };

  const tokenizeModifiers = (group: Group, index: number): number => {
    const modifier: Group['modifier'] = {
      ignoreCase: null,
      multiline: null,
      dotAll: null,
    };
    let enable = true;
    let hasFlag = false;
    while (index < regexpStr.length) {
      const flag = regexpStr[index];
      if (isModifier(flag)) {
        const property = modifierProperties[flag];
        if (modifier[property] !== null) {
          throw columnError(regexpStr, 'Repeated flag in flag group', index);
        }
        modifier[property] = enable;
        hasFlag = true;
      } else if (flag === '-') {
        if (!enable) {
          throw columnError(regexpStr, 'Multiple dashes in flag group', index);
        }
        enable = false;
      } else {
        break;
      }
      index++;
    }
    if (!hasFlag && regexpStr[index] === ':') {
      throw columnError(regexpStr, 'Invalid flag group', index);
    }
    if (regexpStr[index] !== ':') {
      throw columnError(regexpStr, 'Invalid group', index);
    }
    group.modifier = modifier;
    group.remember = false;
    return index + 1;
  };

  // Iterate through each character in string.
  while (i < regexpStr.length) {
    switch (c = regexpStr[i++]) {
      // Handle escaped characters, inclues a few sets.
      case '\\': {
        if (i === regexpStr.length) {
          throw regexpError(regexpStr, '\\ at end of pattern');
        }
        if (regexpStr[i] === 'k') {
          const parsed = readNamedReference(regexpStr, i);
          if ('error' in parsed) {
            if (unicodeMode === 'u') {
              throw parsed.error;
            }
            referenceQueue.push(parsed);
          } else {
            currentStack.push(parsed.result);
            referenceQueue.push({
              reference: parsed.result,
              stack: currentStack,
              index: currentStack.length - 1,
              raw: regexpStr.slice(i, parsed.nextIndex),
            });
            i = parsed.nextIndex;
            break;
          }
        }
        const escaped = readEscapedToken(regexpStr, i - 1, false, unicodeMode);
        currentStack.push(escaped.result);
        if (escaped.result.type === types.REFERENCE) {
          referenceQueue.push({
            reference: escaped.result,
            stack: currentStack,
            index: currentStack.length - 1,
            digits: regexpStr.slice(i, escaped.nextIndex),
            slashIndex: i - 1,
          });
        }
        i = escaped.nextIndex;
        break;
      }


      // Positionals.
      case '^':
        currentStack.push({ type: types.POSITION, value: '^' });
        break;

      case '$':
        currentStack.push({ type: types.POSITION, value: '$' });
        break;


      // Handle custom sets.
      case '[': {
        // Check if this class is 'anti' i.e. [^abc].
        let not;
        if (regexpStr[i] === '^') {
          not = true;
          i++;
        } else {
          not = false;
        }

        // Get all the characters in class.
        let classTokens = tokenizeClassAt(regexpStr, i, unicodeMode);

        // Advance index past closing ']'.
        i = classTokens[1];
        currentStack.push({
          type: types.SET,
          set: classTokens[0],
          not,
        });

        break;
      }


      // Class of any character (except line terminators unless dotAll is active).
      case '.':
        currentStack.push(sets.anyChar(dotAll));
        break;


      // Push group onto stack.
      case '(': {
        // Create group.
        let group: Group = {
          type: types.GROUP,
          stack: [],
          remember: true,
        };

        // If this is a special kind of group.
        if (regexpStr[i] === '?') {
          c = regexpStr[i + 1];
          i += 2;

          // A lookbehind, `(?<=` or `(?<!`, is handled like the matching lookahead.
          if (c === '<' && (regexpStr[i] === '=' || regexpStr[i] === '!')) {
            group.lookBehind = true;
            c = regexpStr[i++];
          }

          // Match if followed by (or preceded by, for a lookbehind).
          if (c === '=') {
            group.followedBy = true;
            group.remember = false;

          // Match if not followed by (or not preceded by, for a lookbehind).
          } else if (c === '!') {
            group.notFollowedBy = true;
            group.remember = false;
          } else if (c === '<') {
            const parsedName = readGroupName(regexpStr, i);
            group.name = parsedName.result;
            i = parsedName.nextIndex;
          } else if (c === ':') {
            group.remember = false;
          } else if (isModifier(c) || c === '-') {
            i = tokenizeModifiers(group, i - 1);
          } else if (c === '\\') {
            throw columnError(regexpStr, 'Invalid group', i - 1);
          } else {
            throw columnError(regexpStr, `Invalid group, character '${c}' after '?'`, i - 1);
          }
        }

        // Named groups are numbered together with the unnamed ones.
        if (group.remember) {
          groupCount += 1;
          if (group.name) {
            hasNamedGroup = true;
          }
        }

        // Insert subgroup into current group stack.
        currentStack.push(group);

        // Remember the current group for when the group closes.
        groupStack.push(currentGroup);
        dotAllStack.push(dotAll);
        if (group.modifier && group.modifier.dotAll !== null) {
          dotAll = group.modifier.dotAll;
        }

        // Make this new group the current group.
        currentGroup = group;
        currentStack = group.stack;

        break;
      }


      // Pop group out of stack.
      case ')':
        if (groupStack.length === 0) {
          throw columnError(regexpStr, 'Unmatched )', i - 1);
        }
        currentGroup = groupStack.pop();
        dotAll = dotAllStack.pop();

        // Check if this group has a PIPE.
        // To get back the correct active stack.
        currentStack = currentGroup.options ?
          currentGroup.options[currentGroup.options.length - 1] :
          currentGroup.stack;

        break;


      // Use pipe character to give more choices.
      case '|': {
        // Create array where options are if this is the first PIPE
        // in this clause.
        if (!currentGroup.options) {
          currentGroup.options = [currentGroup.stack];
          delete currentGroup.stack;
        }
        // Create a new stack and add to options for rest of clause.
        let stack: Token[] = [];
        currentGroup.options.push(stack);
        currentStack = stack;

        break;
      }


      // Repetition.
      // For every repetition, remove last element from current stack
      // then insert back a RANGE object.
      // This design is chosen because there could be more than
      // one repetition symbols in a regex i.e. `a?+{2,3}`.
      case '{': {
        const repetition = readRepetition(regexpStr, i);
        if (repetition !== null) {
          const startCol = i;
          i = repetition.nextIndex;
          pushRepetition(repetition.result.min, repetition.result.max, startCol);
        } else {
          currentStack.push({
            type: types.CHAR,
            value: 123,
          });
        }

        break;
      }

      case '?': {
        if (currentStack.length === 0) {
          throw repeatError(i);
        }
        const lastToken = currentStack[currentStack.length - 1];
        if (lastToken && lastToken.type === types.REPETITION) {
          const repetition = lastToken as Repetition;
          if (repetition.lazy) {
            throw repeatError(i);
          }
          repetition.lazy = true;
          break;
        }
        pushRepetition(0, 1, i);
        break;
      }

      case '+':
        pushRepetition(1, Infinity, i);
        break;

      case '*':
        pushRepetition(0, Infinity, i);
        break;


      // Default is a character that is not `\[](){}?+*^$`.
      default: {
        const code = unicodeMode ? regexpStr.codePointAt(i - 1) : c.charCodeAt(0);
        if (code > 0xFFFF) {
          i++;
        }
        currentStack.push({
          type: types.CHAR,
          value: code,
        });
      }
    }
  }

  // Check if any groups have not been closed.
  if (groupStack.length !== 0) {
    throw regexpError(regexpStr, 'Unterminated group');
  }

  updateReferences(referenceQueue, groupCount, hasNamedGroup, regexpStr, unicodeMode);
  if (hasNamedGroup) {
    updateNamedReferences(referenceQueue, start, regexpStr);
  }

  return start;
};

const collectNamedGroups = (
  node: Root | Group,
  namedGroups: Map<string, number>,
  counter = { count: 0 },
): void => {
  const branches = node.options ?? [node.stack];
  for (const branch of branches) {
    for (let token of branch) {
      while (token.type === types.REPETITION) {
        token = token.value;
      }
      if (token.type === types.GROUP) {
        if (token.remember) {
          counter.count += 1;
          if (token.name && !namedGroups.has(token.name)) {
            namedGroups.set(token.name, counter.count);
          }
        }
        collectNamedGroups(token, namedGroups, counter);
      }
    }
  }
};

const replaceWithChars = (refToken: Reference, stack: Token[], index: number, values: number[]) => {
  const chars = values.map((value): Char => ({ type: types.CHAR, value }));
  const slot = stack[index];
  // If no quantifier followed `refToken`, it still sits directly at `stack[index]`.
  if (slot === refToken) {
    stack.splice(index, 1, ...chars);
    return;
  }
  // A trailing quantifier (e.g. `\18?`, `\k<bar>?`) popped `refToken` out of
  // `stack[index]` and wrapped it in one or more REPETITION tokens; attach the
  // last char to the innermost quantifier and splice the leading chars before it.
  let rep = slot as Repetition;
  while (rep.value !== refToken) {
    rep = rep.value as Repetition;
  }
  rep.value = chars.pop();
  stack.splice(index, 0, ...chars);
};

function updateNamedReferences(
  referenceQueue: ReferenceEntry[],
  root: Root,
  regexpStr: string,
) {
  let namedGroups: Map<string, number> | undefined;
  for (const elem of referenceQueue) {
    if ('digits' in elem) continue;
    if (!namedGroups) {
      namedGroups = new Map<string, number>();
      collectNamedGroups(root, namedGroups);
    }
    if ('error' in elem) {
      throw elem.error;
    }
    const groupIndex = namedGroups.get(elem.reference.name);
    if (!groupIndex) {
      throw regexpError(regexpStr, 'Invalid named capture referenced');
    }
    elem.reference.value = groupIndex;
  }
}

/**
 * This is a side effecting function that changes references to chars
 * if there are not enough capturing groups to reference
 * See: https://github.com/fent/ret.js/pull/39#issuecomment-1006475703
 * See: https://github.com/fent/ret.js/issues/38
 */
function updateReferences(
  referenceQueue: ReferenceEntry[],
  groupCount: number,
  hasNamedGroup: boolean,
  regexpStr: string,
  unicodeMode: UnicodeMode,
) {
  // Walk backward so expanding either kind of reference leaves earlier indexes intact.
  for (let i = referenceQueue.length - 1; i >= 0; i--) {
    const elem = referenceQueue[i];
    if ('error' in elem) continue;
    if ('raw' in elem) {
      // Without named groups, \k is a literal k outside u mode.
      if (!hasNamedGroup) {
        if (unicodeMode === 'u') {
          throw regexpError(regexpStr, 'Invalid named capture referenced');
        }
        replaceWithChars(elem.reference, elem.stack, elem.index, Array.from(elem.raw, ch => ch.charCodeAt(0)));
      }
    } else if (groupCount < elem.reference.value) {
      if (unicodeMode === 'u') {
        throw columnError(regexpStr, 'Invalid escape', elem.slashIndex);
      }
      // If there is nothing to reference then turn this into char tokens:
      // an octal escape of up to three digits, or a lone `8` or `9`,
      // followed by the rest of the digits as plain chars.
      // https://github.com/fent/ret.js/pull/39#issuecomment-1008229226
      const { digits } = elem;
      const first = isOctalCode(digits.charCodeAt(0)) ?
        readOctal(digits, 0) :
        { result: digits.charCodeAt(0), nextIndex: 1 };
      const values = [first.result];
      for (const char of digits.slice(first.nextIndex)) {
        values.push(char.charCodeAt(0));
      }
      replaceWithChars(elem.reference, elem.stack, elem.index, values);
    }
  }
}
