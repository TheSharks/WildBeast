<div align="center">

# TagScript

<p>
  <a href="https://www.npmjs.com/package/@thesharks/tagscript">
    <img src="https://img.shields.io/npm/v/@thesharks/tagscript.svg?style=flat-square" alt="NPM Version" />
  </a>
  <a href="https://opensource.org/licenses/MIT">
    <img src="https://img.shields.io/npm/l/@thesharks/tagscript.svg?style=flat-square" alt="License" />
  </a>
  <a href="https://codecov.io/gh/thesharks/tagscript">
    <img alt="Codecov" src="https://img.shields.io/codecov/c/github/thesharks/tagscript?style=flat-square" alt="Codecov" />
  </a>
</p>
</div>

---

TagScript is a templating engine that renders text templates with tags, variables, conditionals, math, and string operations.

TagScript succeeds [JagTag-JS](https://github.com/TheSharks/JagTag-JS/). It supports custom tag registries, enforces per-render expansion, depth, and output limits, and treats tag output as literal text.

Full documentation, with a live playground: <https://wildbeast.guide/tagscript/overview/>

Using a coding assistant? Give it the docs as one Markdown file: <https://wildbeast.guide/_llms-txt/tagscript.txt>

## Install TagScript

```bash
npm install @thesharks/tagscript
```

The package is ESM-only and requires Node.js 22 or newer.

## Basic usage

```ts
import { render } from '@thesharks/tagscript'

const result = await render('{upper:hello world}')
console.log(result.output) // HELLO WORLD
```

## Browser usage

Use the `web` subpath when TagScript is bundled for browsers:

```ts
import { render } from '@thesharks/tagscript/web'

const result = await render('Hello {upper:world}')
console.log(result.output) // Hello WORLD
```

The web entrypoint exports the same parser, renderer, registry helpers, and
browser-safe default tags as the main package, but it does not register the
Node-only `{fetch}` tag.

## Use a custom registry

```ts
import { render, createDefaultRegistry } from '@thesharks/tagscript'

const registry = createDefaultRegistry()
const result = await render('{upper:hello}', { registry })
console.log(result.output) // HELLO
```

## Create custom tags

```ts
import { render, createRegistry } from '@thesharks/tagscript'
import type { TagHandler } from '@thesharks/tagscript'

const greetHandler: TagHandler = (_ctx, args) => `Hello, ${args[0]}!`

const registry = createRegistry(
  { greet: greetHandler },
  {} // lazy tags
)

const result = await render('{greet:world}', { registry })
console.log(result.output) // Hello, world!
```

## Use variables

```ts
const result = await render('{get:name}', {
  variables: { name: 'Alice' },
})
console.log(result.output) // Alice
```

## JagTag-JS compatibility

TagScript syntax is mostly compatible with [JagTag-JS](https://github.com/TheSharks/JagTag-JS), with some improvements. Use TagScript's native syntax in new templates.

TagScript maintains compatibility modes for some tags to help with migration:

```ts
import { render } from '@thesharks/tagscript'
// Regex tags need a safety checker. This one uses `recheck`, an optional
// peer dependency: npm install recheck
import { recheckSafety } from '@thesharks/tagscript/recheck'

const regexResult = await render(
  String.raw`{replaceregex:\d+|with:X|in:I have 5 cats and 23 shirts}`,
  { regexSafety: recheckSafety },
)
console.log(regexResult.output) // I have X cats and X shirts

const ifResult = await render('{if:5|>|3|Yes|No}')
console.log(ifResult.output) // Yes

const mathResult = await render('{math:hello world|-| world}')
console.log(mathResult.output) // hello
```

## Configuration options

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `mode` | `'strict' \| 'ignore'` | `'ignore'` | How to handle unknown tags. |
| `registry` | `TagRegistry` | `defaultRegistry` | Tag registry to use. |
| `variables` | `Record<string, string> \| Map<string, string>` | `{}` | Variables available to tags. |
| `args` | `string[]` | `undefined` | Arguments available through `{arg}` and `{args}`. |
| `discord` | `DiscordContext` | `undefined` | Discord-specific context for Discord tags. |
| `tagStore` | `TagStore` | `undefined` | Store of user tags. Names matching neither a handler nor a variable resolve here and execute as templates. |
| `enableJs` | `boolean` | `false` | Enable JavaScript execution. |
| `sandbox` | `Sandbox` | `undefined` | Sandbox for JavaScript execution. |
| `enableFetch` | `boolean` | `false` | Enable fetch tag. |
| `fetchOptions` | `RequestInit` | `undefined` | Options to pass to fetch. |
| `fetchAllowedHosts` | `string[]` | `undefined` | Hostnames the fetch tag may request (exact, case-insensitive). When set, every other host is rejected. See [Fetch safety](#fetch-safety). |
| `regexSafety` | `RegexSafety` | `undefined` | Safety checker required by regex tags (`{replaceregex}` and `{if}` with `?`). See [Regular expression safety](#regular-expression-safety). |
| `maxIterations` | `number` | `100` | Maximum template expansions per render. Each `{eval}` and each stored-tag lookup counts as one expansion. |
| `maxOutputLength` | `number` | `100000` | Maximum output length, enforced while output accumulates. |
| `maxDepth` | `number` | `100` | Maximum nested tag depth. |
| `maxFetchRequests` | `number` | `3` | Maximum fetch requests per render. |
| `regexPatternLength` | `number` | `1000` | Maximum regex pattern length. |
| `maxRegexInputLength` | `number` | `10000` | Maximum input length for regex operations. |
| `maxRegexOperations` | `number` | `10` | Maximum regex evaluations per render (`{if}` with `?`, `{replaceregex}`). |
| `maxWork` | `number` | `1000000` | Maximum work per render: one unit per tag call plus one per character of every rendered argument. Limits how long a render can take. |

## Built-in tags

These tags ship in the default registry, grouped by purpose.

### String manipulation

| Tag | Description |
|-----|-------------|
| `{upper:text}` | Convert to uppercase. |
| `{lower:text}` | Convert to lowercase. |
| `{length:text}` | String length in UTF-16 code units, matching JagTag (an emoji like 😀 counts as 2). |
| `{replace:text\|search\|replacement}` | Replace text. The replacement is literal. |
| `{replaceregex:text\|pattern\|replacement}` | Replace using regex. Supports `/pattern/flags` syntax, and `$1`, `$&` and the other `String.replace` patterns in the replacement. |
| `{replaceregex:pattern\|with:replacement\|in:text}` | JagTag-compatible syntax for regex replacement. Both the `with:` and `in:` markers must be present; otherwise the arguments read as the native syntax. The same rule applies to `{replace}`. |
| `{reverse:text}` | Reverse string. Grapheme-aware. |
| `{url:text}` | URL encode string. |
| `{substring:text\|start\|end}` | Extract substring. Negative indices count from the end. |
| `{oneline:text}` | Replace newlines with spaces. |
| `{hash:text}` | Java-style hashCode of string (matches JagTag). |

### Math

| Tag | Description |
|-----|-------------|
| `{math:a\|op\|b\|op\|c...}` | JagTag-compatible math operations. Supports `+`, `-`, `*`, `/`, `^`, `%` with the usual precedence; `^` is right-associative (`{math:2\|^\|3\|^\|2}` is 512). Non-numeric operands fall back to string mode: `+` concatenates, `-` removes the first occurrence of the right operand, other operators join the operands literally. |
| `{abs:value}` | Absolute value. |
| `{sin:value}` | Sine. |
| `{cos:value}` | Cosine. |
| `{tan:value}` | Tangent. |
| `{sqrt:value}` | Square root. |
| `{pi}` | Pi constant. |
| `{e}` | Euler's number. |
| `{add:a\|b}` | Addition. |
| `{subtract:a\|b}` | Subtraction. |
| `{multiply:a\|b}` | Multiplication. |
| `{divide:a\|b}` | Division. |
| `{pow:a\|b}` | Power (a^b). |
| `{mod:a\|b}` | Modulo. |
| `{choose:a\|b\|c}` | Random choice from pipe-separated values. |
| `{range:start\|end\|step}` | Generate number range. Maximum 2000 values; bounds must be safe integers. |
| `{random:min\|max}` | Random integer between min and max, inclusive. |
| `{ceil:value}` | Ceiling. |
| `{floor:value}` | Floor. |
| `{round:value}` | Round to nearest integer. |
| `{base:n\|radix}` | Convert `n` to another base (radix 2 to 36), for example `{base:255\|16}` returns `ff`. |

### Time

| Tag | Description |
|-----|-------------|
| `{now}` | Current timestamp. |
| `{time}` | Formatted time. |

### Variables

| Tag | Description |
|-----|-------------|
| `{set:name\|value}` | Set variable. |
| `{get:name}` | Get variable. |
| `{delete:name}` | Delete variable. |

### Arguments

| Tag | Description |
|-----|-------------|
| `{arg:index}` | Get argument at index. |
| `{args}` | Get all arguments. |
| `{argslen}` | Get argument count. |

### Control flow

| Tag | Description |
|-----|-------------|
| `{if:a\|operator\|b\|then\|else}` | Conditional. Operators: `=`, `!=`, `>`, `<`, `>=`, `<=`, `~` (fuzzy match), `?` (regex match). |
| `{note:text}` | Comment. Ignored in output. |
| `{ignore:text}` | Render `text` literally without executing the tags inside it. |
| `{eval:template}` | Execute rendered text as a template. The only tag that turns output back into TagScript; see [Literal output](#literal-output-and-eval). |

### Discord

| Tag | Description |
|-----|-------------|
| `{userid}` | User ID. |
| `{usertag}` | User tag. |
| `{mention}` | Mention user. |
| `{channelid}` | Channel ID. |
| `{server}` | Server name. |
| `{serverid}` | Server ID. |
| `{avatar}` | User avatar URL. |

### JavaScript

| Tag | Description |
|-----|-------------|
| `{js:code}` | Execute JavaScript. Requires `enableJs: true` and `sandbox`. |
| `{javascript:code}` | Alias for `{js}`. |

### Miscellaneous

| Tag | Description |
|-----|-------------|
| `{uuid}` | Generate random UUID v4. |

### Network

| Tag | Description |
|-----|-------------|
| `{fetch:url\|method}` | Fetch content from URL. Requires `enableFetch: true`. Available from the Node entrypoint only. |

### Fetch safety

The fetch tag can reach network resources, so treat it as attacker-controllable when templates come from untrusted users. TagScript applies several safeguards:

- Only `http:` and `https:` URLs are allowed. Other schemes (`file:`, `ftp:`, ...) are rejected.
- Requests to loopback, private, link-local and cloud-metadata IP literals are blocked, including `localhost`/`*.localhost` and IPv4-mapped IPv6 forms such as `::ffff:127.0.0.1`.
- Redirects are followed manually, at most 5 hops, and every hop is validated against the same scheme, allowlist, and private-address rules as the initial URL. An allowed host can't bounce the request somewhere forbidden.
- Responses are streamed and aborted once they exceed `maxOutputLength`, so a large remote body can't exhaust memory.
- The whole redirect chain shares a 10-second `AbortSignal.timeout` unless your `fetchOptions` supplies its own signal.
- Fetched output is literal text, like all tag output, so remote bodies can't inject executable tags.

The IP checks only cover literal addresses in the URL. A hostname that resolves to a private address via DNS (DNS rebinding) is **not** blocked, because pinning the resolved address is out of scope. For untrusted templates, set `fetchAllowedHosts` to an explicit allowlist:

```ts
await render('{fetch:https://api.example.com/data}', {
  enableFetch: true,
  fetchAllowedHosts: ['api.example.com'],
})
```

## Normal tags vs lazy tags

Normal tags receive arguments as pre-rendered strings (`string[]`), used by tags such as `{upper}`, `{replace}`, and `{add}`. Lazy tags receive raw AST segments (`Segment[]`) so the handler decides whether and when to render each argument, used by tags such as `{if}`, `{note}`, and `{fetch}`.

## Handle errors

By default, TagScript runs in `'ignore'` mode where unknown tags are left as-is. Use `mode: 'strict'` to throw errors on unknown tags.

```ts
// Default behavior: leave unknown tags untouched
const result1 = await render('{unknown:tag}')
console.log(result1.output) // {unknown:tag}

// Strict mode: throw error
await render('{unknown:tag}', { mode: 'strict' })
// throws RenderError: Unknown tag: unknown
```

## Execute JavaScript

To enable `{js}`, set `enableJs: true` and pass a `sandbox` implementation such as `isolated-vm` configured with a memory limit and an execution timeout:

```ts
import { render } from '@thesharks/tagscript'
import ivm from 'isolated-vm'

const isolate = new ivm.Isolate({ memoryLimit: 128 })
const context = await isolate.createContext()
const sandbox = {
  execute: async (code: string) => {
    const script = await isolate.compileScript(code)
    // Always pass a timeout: the memory limit alone doesn't stop an
    // infinite loop from burning CPU forever.
    const result = await script.run(context, { timeout: 1000 })
    return { text: String(result ?? '') }
  },
}

const result = await render('{js:2 + 2}', { enableJs: true, sandbox })
console.log(result.output) // 4
```

## Avoid string interpolation issues

JavaScript string literals interpret escape sequences such as `\d` before TagScript parses the template, turning `\d` into `d`. Pass templates with `String.raw` to preserve backslashes:

```ts
import { render } from '@thesharks/tagscript'
import { recheckSafety } from '@thesharks/tagscript/recheck'

// Incorrect: JavaScript turns \d into d, so the pattern matches the letter d
const wrongTemplate = `{replaceregex:I have 5 cats and 23 shirts|\d+|X}`
const wrongResult = await render(wrongTemplate, { regexSafety: recheckSafety })
console.log(wrongResult.output) // "I have 5 cats anX 23 shirts"

// Correct: use String.raw
const template = String.raw`{replaceregex:I have 5 cats and 23 shirts|\d+|X}`
const result = await render(template, { regexSafety: recheckSafety })
console.log(result.output) // I have X cats and X shirts
```

## Literal output and eval

Tag output is literal. Whatever a handler returns (an argument, a variable, a Discord context value, a fetched body, a sandbox result) is appended to the output as plain text and is never parsed as TagScript again. Caller-controlled data can't inject executable tags:

```ts
const result = await render('{args}', { args: ['{js:steal()}'] })
console.log(result.output) // {js:steal()}
```

Two things deliberately cross back from text to template:

- `{eval}` renders its argument, then executes the result as TagScript. Use it when a variable or stored value intentionally holds a template:

  ```ts
  const result = await render('{eval:{get:greeting}}', {
    variables: { greeting: '{upper:hello}' },
  })
  console.log(result.output) // HELLO
  ```

- `tagStore` contents. When a tag name matches neither a handler nor a variable, the renderer calls `tagStore.getTagContents(name)` and executes the returned string as template source. This is how stored user tags call each other.

Both are bounded: each `{eval}` and each stored-tag expansion counts against `maxIterations` (default 100), and `maxDepth` caps nesting, including inside lazy tags like `{if}` and `{eval}`. Runaway recursion throws a `RenderError` instead of hanging. The size limits don't bound time on their own, because a template can run `{eval}` many times over long strings, so `maxWork` also caps the total work of a render.

Escapes follow the same rule: `\{upper:x\}` renders as the literal text `{upper:x}` and stays that way. Rendered output is never re-parsed, so the escaped tag can't execute on a later pass.

## Regular expression safety

Regex tags (`{replaceregex}` and `{if}` with `?`) require a `regexSafety` checker and fail closed, rejecting any pattern the checker does not positively verify as safe, including on analysis timeout. The `@thesharks/tagscript/recheck` entry point provides `recheckSafety`, backed by the optional `recheck` peer dependency. Each render is also limited to `maxRegexOperations` regex evaluations, because pattern analysis costs time.

Static regex analysis can produce false positives and does not guarantee linear-time execution for every pattern.

For complete safety, use [RE2](https://github.com/uhop/node-re2). RE2 only works in Node.js environments, but it guarantees linear-time regex execution. See the [RE2 integration example](./examples/re2.ts) for implementation details.

## License

MIT
