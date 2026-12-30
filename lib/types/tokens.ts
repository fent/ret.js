import { types } from './types';

type Base<T, K> = { type: T } & K

type ValueType<T, K> = Base<T, { value: K }>

export type Root = Base<types.ROOT, {
  /** Sequence of tokens when the root has no top-level alternation (`|`). */
  stack?: Token[];
  /** Alternation branches (`a|b`); used instead of `stack` when `|` is present. */
  options?: Token[][];
  /** Optional regex flags string passed to `ret(pattern, flags)` (e.g. `'is'`). */
  flags?: string;
}>

export type Group = Base<types.GROUP, {
  /** Sequence of tokens when the group has no top-level alternation (`|`). */
  stack?: Token[];
  /** Alternation branches (`(a|b)`); used instead of `stack` when `|` is present. */
  options?: Token[][];
  /** Whether the group captures its match (`false` for `(?:...)` and lookarounds). */
  remember: boolean;
  /** `(?=...)`, or `(?<=...)` with `lookBehind`. Zero-width; `remember` is false. */
  followedBy?: boolean;
  /** `(?!...)`, or `(?<!...)` with `lookBehind`. Zero-width; `remember` is false. */
  notFollowedBy?: boolean;
  /** With `followedBy` or `notFollowedBy`: the assertion looks behind the current position. */
  lookBehind?: boolean;
  /** Capture group name for `(?<name>...)`. */
  name?: string;
  /** Inline flag modifiers for `(?ims-ims:...)`; `true` enabled, `false` disabled, `null` unchanged. */
  modifier?: {
    ignoreCase: boolean | null;
    multiline: boolean | null;
    dotAll: boolean | null;
  };
}>

export type SetSource = '.' | '\\w' | '\\W' | '\\d' | '\\D' | '\\s' | '\\S';

export type Set = Base<types.SET, {
  /** Character class elements (chars, ranges, nested predefined sets, or Unicode property escapes). */
  set: SetTokens;
  /** Whether the character class is negated (`[^...]`, `\D`, `\W`, `\S`, `.`). */
  not: boolean;
  /** Predefined shorthand this set originated from (`.`, `\w`, `\W`, `\d`, `\D`, `\s`, `\S`), if any. */
  source?: SetSource;
}>

export type Range = Base<types.RANGE, {
  /** Inclusive start character code (`a` in `[a-z]`). */
  from: number;
  /** Inclusive end character code (`z` in `[a-z]`). */
  to: number;
}>

export type Repetition = Base<types.REPETITION, {
  /** Minimum repetition count. */
  min: number;
  /** Maximum repetition count (`Infinity` for `*`, `+`, `{n,}`). */
  max: number;
  /** Repeated token. */
  value: Token;
  /** Whether the repetition is lazy, matching as few times as possible (`*?`, `+?`, `??`, `{m,n}?`). */
  lazy?: boolean;
}>

/** Position match such as start/end of line or word boundary (`^`, `$`, `\b`, `\B`). */
export type Position = ValueType<types.POSITION, '$' | '^' | 'b' | 'B'>
/** Capturing group back-reference (`\1`, `\2`, ... or named `\k<name>`). */
export type Reference = Base<types.REFERENCE, {
  /** 1-based capturing group index. */
  value: number;
  /** Capture group name when written as a named back-reference (`\k<name>`). */
  name?: string;
}>
/** Single literal character represented by its character code. */
export type Char = ValueType<types.CHAR, number>

/** Unicode property escape, with the text inside the braces and negation for \P. */
export type UnicodeProperty = Base<types.UNICODE_PROPERTY, {
  value: string;
  not: boolean;
}>

export type Token = Group | Position | Set | Repetition | Reference | Char | UnicodeProperty;
export type Tokens = Root | Token;

export type SetToken = Range | Char | Set | UnicodeProperty;
export type SetTokens = SetToken[];
