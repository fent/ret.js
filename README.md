# Regular Expression Tokenizer

Tokenizes strings that represent a regular expressions.

[![npm](https://img.shields.io/npm/v/ret)](https://www.npmjs.com/package/ret)
[![Node.js CI](https://github.com/fent/ret.js/actions/workflows/nodejs.yml/badge.svg)](https://github.com/fent/ret.js/actions/workflows/nodejs.yml)
[![codecov](https://codecov.io/gh/fent/ret.js/branch/master/graph/badge.svg)](https://codecov.io/gh/fent/ret.js)
[![CodSpeed Badge](https://img.shields.io/endpoint?url=https://codspeed.io/badge.json)](https://codspeed.io/fent/ret.js)

# Usage

```js
const ret = require('ret');

let tokens = ret(/foo|bar/.source);
// Or pass flags as an optional second argument:
let dotAllTokens = ret(/a.b/s.source, /a.b/s.flags);
```

`tokens` will contain the following object

```js
{
  "type": ret.types.ROOT,
  "options": [
    [ { "type": ret.types.CHAR, "value": 102 },
      { "type": ret.types.CHAR, "value": 111 },
      { "type": ret.types.CHAR, "value": 111 } ],
    [ { "type": ret.types.CHAR, "value":  98 },
      { "type": ret.types.CHAR, "value":  97 },
      { "type": ret.types.CHAR, "value": 114 } ]
  ]
}
```

# Reconstructing Regular Expressions from Tokens

The `reconstruct` function accepts a token and returns its corresponding regular expression fragment as a string.

```ts
import ret, { reconstruct, types, type Set } from 'ret'
const tokens = ret(/foo|bar/.source)
const setToken: Set = {
    "type": types.SET,
    "set": [
      { "type": types.CHAR, "value": 97 },
      { "type": types.CHAR, "value": 98 },
      { "type": types.CHAR, "value": 99 }
    ],
    "not": true
  }
reconstruct(tokens)                               // 'foo|bar'
reconstruct({ "type": types.CHAR, "value": 102 }) // 'f'
reconstruct(setToken)                             // '[^abc]'
```

# Token Types

`ret.types` is a collection of the various token types exported by ret.

### ROOT

Only used in the root of the regexp. This is needed due to the posibility of the root containing a pipe `|` character. In that case, the token will have an `options` key that will be an array of arrays of tokens. If not, it will contain a `stack` key that is an array of tokens. When a non-empty `flags` string is passed as the second argument to `ret(pattern, flags)`, `flags` is included on the root token.

```js
{
  "type": ret.types.ROOT,
  "stack": [token1, token2...],
}
```

```js
{
  "type": ret.types.ROOT,
  "options" [
    [token1, token2...],
    [othertoken1, othertoken2...]
    ...
  ],
}
```

### GROUP

Groups contain tokens that are inside of a parenthesis. If the group begins with `?` followed by another character, it's a special type of group:

* `:` — non-capturing group (`remember: false`).
* `=` — positive lookahead; matches only if followed by this group (`followedBy: true`).
* `!` — negative lookahead; matches only if NOT followed by this group (`notFollowedBy: true`).
* `<=` — positive lookbehind; matches only if preceded by this group (`followedBy: true`, `lookBehind: true`).
* `<!` — negative lookbehind; matches only if NOT preceded by this group (`notFollowedBy: true`, `lookBehind: true`).

Check `lookBehind` before treating `followedBy` or `notFollowedBy` as a lookahead.

Like root, it can contain an `options` key instead of `stack` if there is a pipe.

```js
{
  "type": ret.types.GROUP,
  "remember" true,
  "followedBy": false,
  "notFollowedBy": false,
  "stack": [token1, token2...],
}
```

```js
{
  "type": ret.types.GROUP,
  "remember" true,
  "followedBy": false,
  "notFollowedBy": false,
  "options" [
    [token1, token2...],
    [othertoken1, othertoken2...]
    ...
  ],
}
```

Modifier groups such as `(?im-s:hello)` are non-capturing (`remember: false`) and have a `modifier` object:

```js
{
  ignoreCase: true,
  multiline: true,
  dotAll: false,
}
```

The properties correspond to the `i`, `m`, and `s` flags. A value of `true` enables the flag, `false` disables it, and `null` leaves it unspecified. Ordinary groups have no `modifier` property. Modifiers apply only within their group; nested groups can override them.

`reconstruct` writes modifiers in `i`, `m`, `s` order, with a dash only when flags are disabled. Equivalent input spellings may therefore be normalized: `(?mi-:hello)` becomes `(?im:hello)`.

### POSITION

`\b`, `\B`, `^`, and `$` specify positions in the regexp.

```js
{
  "type": ret.types.POSITION,
  "value": "^",
}
```

### SET

Contains a key `set` specifying what tokens are allowed and a key `not` specifying if the set should be negated. A set can contain other sets, ranges, characters, and Unicode property escapes. Predefined shorthand sets also include a `source` property (`'.'`, `'\\w'`, `'\\W'`, `'\\d'`, `'\\D'`, `'\\s'`, or `'\\S'`) indicating what token they originated from. For `.`, when `s` (`dotAll`) is active via `flags` or an inline `(?s:...)` modifier group, `set` is `[]` with `not: true` (matching any character including line terminators) instead of excluding `\n`, `\r`, `\u2028`, and `\u2029`.

```js
{
  "type": ret.types.SET,
  "set": [token1, token2...],
  "not": false,
  "source": "\\w",
}
```

### RANGE

Used in set tokens to specify a character range. `from` and `to` are character codes.

```js
{
  "type": ret.types.RANGE,
  "from": 97,
  "to": 122,
}
```

### REPETITION

```js
{
  "type": ret.types.REPETITION,
  "min": 0,
  "max": Infinity,
  "value": token,
  "lazy": false,
}
```

If a quantifier is lazy / non-greedy (such as `+?`, `*?`, `??`, or `{n,m}?`), `lazy` will be set to `true`.

### REFERENCE

References a capturing group by 1-based index (`\1`, `\2`, ...) or by name (`\k<name>`). Named back-references include both the resolved `value` index and the group `name`.

```js
{
  "type": ret.types.REFERENCE,
  "value": 1,
  "name": "foo",
}
```

### CHAR

Represents a single character token. `value` is the character code. This might seem a bit cluttering instead of concatenating characters together. But since repetition tokens only repeat the last token and not the last clause like the pipe, it's simpler to do it this way.

```js
{
  "type": ret.types.CHAR,
  "value": 123,
}
```

### UNICODE_PROPERTY

Represents a [Unicode property escape](https://github.com/tc39/proposal-regexp-unicode-property-escapes) inside or outside a character class when the `u` or `v` flag is set. `value` is the text inside the braces as written, and `not` is `true` for `\P{...}` and `false` for `\p{...}`. Property names and values are validated against the host JavaScript engine for `u` and `v` mode.

```js
// \p{Script=Greek}
{
  "type": ret.types.UNICODE_PROPERTY,
  "value": "Script=Greek",
  "not": false,
}
```

## Errors

ret.js will throw errors if given a string with an invalid regular expression. All possible errors are

* Invalid group. When a group with an immediate `?` character is followed by an invalid character. It can only be followed by `:`, `=`, `!`, `<=`, `<!`, `<` and a group name, or modifier flags (`i`, `m`, `s`, optionally with `-`). Example: `/(?_abc)/`
* Nothing to repeat. Thrown when a repetitional token is used as the first token in the current clause (at the beginning of a regexp or group, or right after a pipe), immediately following an already lazy repetitional, or after a position (`^`, `$`, `\b`, `\B`), a lookbehind, or, in `u` or `v` mode, a lookahead. Example: `/foo|?bar/`, `/{1,3}foo|bar/`, `/foo(+bar)/`, `/foo+??/`, `/^*foo/`, `/(?<=foo)+/`
* Unmatched ). A group was not opened, but was closed. Example: `/hello)2u/`
* Unterminated group. A group was not closed. Example: `/(1(23)4/`
* Unterminated character class. A custom character set was not closed. Example: `/[abc/`
* Range out of order in character class. A range inside `[...]` has a start character code greater than its end character code. Example: `/[z-a]/`
* Numbers out of order in quantifier. A `{n,m}` quantifier has a minimum greater than its maximum. Example: `/a{3,1}/`
* Invalid escape. In `u` mode, an escape is disallowed or malformed and has no more specific error, or a decimal backreference has no corresponding capture group. Examples include `/\a/u`, `/\x4/u`, `/[\8]/u`, and `/\2(a)/u`.
* Invalid decimal escape. In `u` mode, `\0` is followed by a decimal digit outside a character class, as in `/\01/u`.
* Invalid class escape. In a character class in `u` mode, `\0` is followed by a decimal digit or a backslash is followed by a digit from `1` through `7`, as in `/[\01]/u` and `/[\1]/u`.
* Invalid Unicode escape. In `u` or `v` mode, a brace-enclosed `\u{...}` escape is malformed or exceeds `0x10FFFF`. In `u` mode, this also applies when an unbraced `\u` is followed by fewer than four hex digits or `\c` is followed by no ASCII letter. Examples include `/\u{110000}/u`, `/\u123/u`, and `/[\c]/u`.
* Invalid named reference / Invalid named capture referenced. Outside a class, `\k` lacks `<` or names a group that does not exist, in `u` mode or when the pattern has a named group. Malformed names use the capture group name errors. Examples: `/\k/u`, `/(?<a>a)\k<b>/u`
* Invalid property name. In `u` or `v` mode, `\p` and `\P` require a brace-enclosed property value or `Name=Value` pair. Example: `/\p{Script=}/u`

# Regular Expression Syntax

`ret` parses a subset of [JavaScript regular expression syntax](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/RegExp) and is not a complete syntax validator — some unsupported constructs are tokenized as literal characters instead of throwing.

### Partial support
* Named capturing groups `(?<name>...)`: ASCII identifier names only (non-ASCII Unicode names are rejected).
* Flags: `u`/`v` mode supports `\u{...}` code-point escapes, surrogate pairs, and Unicode property escapes, and `u` mode throws for unknown, incomplete or octal escapes and for references to groups that do not exist. Strict escape validation in `v` mode and `v`-mode set operations are not implemented yet.

### Not supported yet
* `v`-mode character class set operations (e.g. `[[a-z]--[aeiou]]`)

# Examples

`/abc/`

```js
{
  "type": ret.types.ROOT,
  "stack": [
    { "type": ret.types.CHAR, "value": 97 },
    { "type": ret.types.CHAR, "value": 98 },
    { "type": ret.types.CHAR, "value": 99 }
  ]
}
```

`/[abc]/`

```js
{
  "type": ret.types.ROOT,
  "stack": [{
    "type": ret.types.SET,
    "set": [
      { "type": ret.types.CHAR, "value": 97 },
      { "type": ret.types.CHAR, "value": 98 },
      { "type": ret.types.CHAR, "value": 99 }
    ],
    "not": false
  }]
}
```

`/[^abc]/`

```js
{
  "type": ret.types.ROOT,
  "stack": [{
    "type": ret.types.SET,
    "set": [
      { "type": ret.types.CHAR, "value": 97 },
      { "type": ret.types.CHAR, "value": 98 },
      { "type": ret.types.CHAR, "value": 99 }
    ],
    "not": true
  }]
}
```

`/[a-z]/`

```js
{
  "type": ret.types.ROOT,
  "stack": [{
    "type": ret.types.SET,
    "set": [
      { "type": ret.types.RANGE, "from": 97, "to": 122 }
    ],
    "not": false
  }]
}
```

`/\w/`

```js
// Similar logic for `\W`, `\d`, `\D`, `\s` and `\S`
{
  "type": ret.types.ROOT,
  "stack": [{
    "type": ret.types.SET,
    "set": [{
      { "type": ret.types.CHAR, "value": 95 },
      { "type": ret.types.RANGE, "from": 97, "to": 122 },
      { "type": ret.types.RANGE, "from": 65, "to": 90 },
      { "type": ret.types.RANGE, "from": 48, "to": 57 }
    }],
    "not": false
  }]
}
```

`/./`

```js
// any character but CR, LF, U+2028 or U+2029
{
  "type": ret.types.ROOT,
  "stack": [{
    "type": ret.types.SET,
    "set": [
      { "type": ret.types.CHAR, "value": 10 },
      { "type": ret.types.CHAR, "value": 13 },
      { "type": ret.types.CHAR, "value": 8232 },
      { "type": ret.types.CHAR, "value": 8233 }
    ],
    "not": true
  }]
}
```

`/a*/`

```js
{
  "type": ret.types.ROOT,
  "stack": [{
    "type": ret.types.REPETITION,
    "min": 0,
    "max": Infinity,
    "value": { "type": ret.types.CHAR, "value": 97 }
  }]
}
```

`/a+/`

```js
{
  "type": ret.types.ROOT,
  "stack": [{
    "type": ret.types.REPETITION,
    "min": 1,
    "max": Infinity,
    "value": { "type": ret.types.CHAR, "value": 97 },
  }]
}
```

`/a?/`

```js
{
  "type": ret.types.ROOT,
  "stack": [{
    "type": ret.types.REPETITION,
    "min": 0,
    "max": 1,
    "value": { "type": ret.types.CHAR, "value": 97 }
  }]
}
```

`/a{3}/`

```js
{
  "type": ret.types.ROOT,
  "stack": [{
    "type": ret.types.REPETITION,
    "min": 3,
    "max": 3,
    "value": { "type": ret.types.CHAR, "value": 97 }
  }]
}
```

`/a{3,5}/`

```js
{
  "type": ret.types.ROOT,
  "stack": [{
    "type": ret.types.REPETITION,
    "min": 3,
    "max": 5,
    "value": { "type": ret.types.CHAR, "value": 97 }
  }]
}
```

`/a{3,}/`

```js
{
  "type": ret.types.ROOT,
  "stack": [{
    "type": ret.types.REPETITION,
    "min": 3,
    "max": Infinity,
    "value": { "type": ret.types.CHAR, "value": 97 }
  }]
}
```

`/(a)/`

```js
{
  "type": ret.types.ROOT,
  "stack": [{
    "type": ret.types.GROUP,
    "stack": [{ "type": ret.types.CHAR, "value": 97 }],
    "remember": true
  }]
}
```

`/(?:a)/`

```js
{
  "type": ret.types.ROOT,
  "stack": [{
    "type": ret.types.GROUP,
    "stack": [{ "type": ret.types.CHAR, "value": 97 }],
    "remember": false
  }]
}
```

`/(?=a)/`

```js
{
  "type": ret.types.ROOT,
  "stack": [{
    "type": ret.types.GROUP,
    "stack": [{ "type": ret.types.CHAR, "value": 97 }],
    "remember": false,
    "followedBy": true
  }]
}
```

`/(?!a)/`

```js
{
  "type": ret.types.ROOT,
  "stack": [{
    "type": ret.types.GROUP,
    "stack": [{ "type": ret.types.CHAR, "value": 97 }],
    "remember": false,
    "notFollowedBy": true
  }]
}
```

`/(?<=a)/`

```js
{
  "type": ret.types.ROOT,
  "stack": [{
    "type": ret.types.GROUP,
    "stack": [{ "type": ret.types.CHAR, "value": 97 }],
    "remember": false,
    "followedBy": true,
    "lookBehind": true
  }]
}
```

`/a|b/`

```js
{
  "type": ret.types.ROOT,
  "options": [
    [{ "type": ret.types.CHAR, "value": 97 }],
    [{ "type": ret.types.CHAR, "value": 98 }]
  ]
}
```

`/(a|b)/`

```js
{
  "type": ret.types.ROOT,
  "stack": [
    "type": ret.types.GROUP,
    "remember": true,
    "options": [
      [{ "type": ret.types.CHAR, "value": 97 }],
      [{ "type": ret.types.CHAR, "value": 98 }]
    ]
  ]
}
```

`/^/`

```js
{
  "type": ret.types.ROOT,
  "stack": [{
    "type": ret.types.POSITION,
    "value": "^"
  }]
}
```

`/$/`

```js
{
  "type": ret.types.ROOT,
  "stack": [{
    "type": ret.types.POSITION,
    "value": "$"
  }]
}
```

`/\b/`

```js
{
  "type": ret.types.ROOT,
  "stack": [{
    "type": ret.types.POSITION,
    "value": "b"
  }]
}
```

`/\B/`

```js
{
  "type": ret.types.ROOT,
  "stack": [{
    "type": ret.types.POSITION,
    "value": "B"
  }]
}
```

`/\1/`

```js
{
  "type": ret.types.ROOT,
  "stack": [{
    "type": ret.types.REFERENCE,
    "value": 1
  }]
}
```

# Install

    npm install ret


# Tests

Tests are written with [vows](http://vowsjs.org/)

```bash
npm test
```

# Security

To report a security vulnerability, please use the [Tidelift security contact](https://tidelift.com/security). Tidelift will coordinate the fix and disclosure.
