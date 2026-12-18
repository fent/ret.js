import { types, Set, Range, Char } from './types';

type SetsFunc = () => (Range | Char)[]
export type SetFunc = () => Set

const INTS: SetsFunc = () => [{ type: types.RANGE, from: 48, to: 57 }];

const WORDS: SetsFunc = () => [
  { type: types.CHAR, value: 95 },
  { type: types.RANGE, from: 97, to: 122 },
  { type: types.RANGE, from: 65, to: 90 },
  { type: types.RANGE, from: 48, to: 57 },
];

const WHITESPACE: SetsFunc = () => [
  { type: types.CHAR, value: 9 },
  { type: types.CHAR, value: 10 },
  { type: types.CHAR, value: 11 },
  { type: types.CHAR, value: 12 },
  { type: types.CHAR, value: 13 },
  { type: types.CHAR, value: 32 },
  { type: types.CHAR, value: 160 },
  { type: types.CHAR, value: 5760 },
  { type: types.RANGE, from: 8192, to: 8202 },
  { type: types.CHAR, value: 8232 },
  { type: types.CHAR, value: 8233 },
  { type: types.CHAR, value: 8239 },
  { type: types.CHAR, value: 8287 },
  { type: types.CHAR, value: 12288 },
  { type: types.CHAR, value: 65279 },
];

const NOTANYCHAR: SetsFunc = () => [
  { type: types.CHAR, value: 10 },
  { type: types.CHAR, value: 13 },
  { type: types.CHAR, value: 8232 },
  { type: types.CHAR, value: 8233 },
];

// Predefined class objects.
export const words: SetFunc = () => ({ type: types.SET, set: WORDS(), not: false, source: '\\w' });
export const notWords: SetFunc = () => ({ type: types.SET, set: WORDS(), not: true, source: '\\W' });
export const ints: SetFunc = () => ({ type: types.SET, set: INTS(), not: false, source: '\\d' });
export const notInts: SetFunc = () => ({ type: types.SET, set: INTS(), not: true, source: '\\D' });
export const whitespace: SetFunc = () => ({ type: types.SET, set: WHITESPACE(), not: false, source: '\\s' });
export const notWhitespace: SetFunc = () => ({ type: types.SET, set: WHITESPACE(), not: true, source: '\\S' });
export const anyChar = (dotAll = false): Set => ({
  type: types.SET,
  set: dotAll ? [] : NOTANYCHAR(),
  not: true,
  source: '.',
});
