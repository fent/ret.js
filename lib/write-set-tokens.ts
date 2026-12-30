import { types, Set, SetToken, SetTokens } from './types';
import * as sets from './sets-lookup';
import { SetLookup } from './types/set-lookup';

/** The Unicode flag of a regex: `u`, `v` or neither */
export type UnicodeMode = '' | 'u' | 'v';

/**
 * Takes character code and returns character to be displayed in a set
 * @param charCode Character code of set element
 * @param unicodeMode The Unicode flag of the regex
 * @returns The string for the sets character
 */
export function setChar(charCode: number, unicodeMode: UnicodeMode): string {
  // With the `v` flag these are syntax errors in a class unless escaped
  if (unicodeMode === 'v' && '()[{}/|'.includes(String.fromCodePoint(charCode))) {
    return `\\${String.fromCodePoint(charCode)}`;
  }
  return charCode === 94 ? '\\^' :
    charCode === 92 ? '\\\\' :
      charCode === 93 ? '\\]' :
        charCode === 45 ? '\\-' :
          String.fromCodePoint(charCode);
}

/**
 * Test if a character set matches a 'set-lookup'
 * @param set The set to be tested
 * @param param The predefined 'set-lookup' & the number of elements in the lookup
 * @returns True if the character set corresponds to the 'set-lookup'
 */
function isSameSet(set: SetTokens, { lookup, len }: SetLookup): boolean {
  // If the set and the lookup are not of the same length
  // then we immediately know that the lookup will be false
  if (len !== set.length) {
    return false;
  }
  const map = lookup();
  for (const elem of set) {
    if (elem.type === types.SET || elem.type === types.UNICODE_PROPERTY) {
      return false;
    }
    const key = elem.type === types.CHAR ? elem.value : `${elem.from}-${elem.to}`;
    if (map[key]) {
      map[key] = false;
    } else {
      return false;
    }
  }
  return true;
}

/**
 * Writes the tokens for a set
 * @param set The set to display
 * @param isNested Whether the token is nested inside another set token
 * @param unicodeMode The Unicode flag of the regex
 * @returns The tokens for the set
 */
export function writeSetTokens(set: Set, isNested: boolean, unicodeMode: UnicodeMode): string {
  if (set.source) {
    return set.source;
  }
  if (isSameSet(set.set, sets.INTS)) {
    return set.not ? '\\D' : '\\d';
  }
  if (isSameSet(set.set, sets.WORDS)) {
    return set.not ? '\\W' : '\\w';
  }
  // Notanychar is only relevant when not nested inside another set token
  if (set.not && isSameSet(set.set, sets.NOTANYCHAR)) {
    return '.';
  }
  if (isSameSet(set.set, sets.WHITESPACE)) {
    return set.not ? '\\S' : '\\s';
  }
  let tokenString = '';
  for (let i = 0; i < set.set.length; i++) {
    const subset = set.set[i];
    tokenString += writeSetToken(subset, unicodeMode);
  }
  const contents = `${set.not ? '^' : ''}${tokenString}`;
  return isNested ? contents : `[${contents}]`;
}

/**
 * Writes a token within a set
 * @param set The set token to display
 * @returns The token as a string
 */
function writeSetToken(set: SetToken, unicodeMode: UnicodeMode): string {
  if (set.type === types.CHAR) {
    return setChar(set.value, unicodeMode);
  } else if (set.type === types.RANGE) {
    return `${setChar(set.from, unicodeMode)}-${setChar(set.to, unicodeMode)}`;
  } else if (set.type === types.UNICODE_PROPERTY) {
    return `\\${set.not ? 'P' : 'p'}{${set.value}}`;
  }
  return writeSetTokens(set, true, unicodeMode);
}
