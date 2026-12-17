---
title: TagScript internals
description: How the interpreter works, and how to add a tag.
sidebar:
  order: 5
---

Use this guide when changing the `@thesharks/tagscript` interpreter or
adding built-in tags. To use the package in your application, see
[embedding](/tagscript/embedding/). For the language itself, see the
[overview](/tagscript/overview/).

## Package layout

Everything lives in `packages/tagscript/src`:

| Path | What it is |
| --- | --- |
| `parser.ts` | Parses template text into an abstract syntax tree (AST) in one pass. |
| `runtime/renderer.ts` | The renderer. It walks the AST and calls handlers. |
| `runtime/registry.ts`, `default-registry.ts` | Tag name to handler mapping. |
| `runtime/limits.ts` | Default limits and their validation. |
| `recheck.ts` | The `./recheck` entry point: a `regexSafety` checker built on recheck. The only module that imports `recheck`. |
| `runtime/regex-safety.ts` | Asks the configured `regexSafety` checker about regular expression denial of service (ReDoS) and enforces the per-render regex limit. |
| `runtime/entry.ts` | Turns public `RenderOptions` into a `RenderContext`. |
| `tags/` | The built-in handlers, one file per category. |
| `index.ts`, `web.ts` | The two entry points (Node and browser). |
| `sandbox/` | The interface a `{js}` sandbox must implement. |

## Parsing

`parse` makes one pass over the input and returns a tree of text and tag
nodes. The parser has these properties:

- The parser resolves escapes: `\{` becomes a literal `{` inside a text
  node, so the renderer never sees escape sequences. Because rendered
  output is never parsed again, escaped text can't turn back into an
  executable tag later.
- An unclosed `{`, an empty tag name (`{}`), or a stray `}` becomes literal
  text instead of raising an error. Two guards reject pathological input
  without failing on normal input: a fixed recursion limit of 1000, and a
  work budget proportional to input length that rejects inputs crafted to
  force repeated rescanning. The parser memoizes tag parses by position, so
  nested unclosed tags don't multiply work.
- Arguments are sub-segments: `{if:a|b}` parses into a tag node whose
  `args` are each their own segment, which may contain nested tags.
- Every node carries a span (start and end offsets into the source),
  which the renderer uses to reproduce unknown tags exactly as written and
  the docs playground uses for its AST view.

## Rendering

`render` makes a single top-down pass over the parse tree. Whatever a
handler returns goes into the output verbatim and is never parsed as
TagScript again. This is the interpreter's trust boundary.
Arguments, variables, Discord context, fetched bodies, and sandbox results
are all data, so a caller-supplied argument containing `{js:...}` renders
as literal text instead of executing.

Each tag node resolves in this order:

1. Lazy tags (`if`, `eval`, `ignore`, `note`, and `fetch` in the Node
   entry) receive their arguments as unrendered AST segments and decide
   what to render. That's how `{if}` skips the branch it doesn't take.
2. Normal tags get their arguments rendered first (depth-first, left to
   right, so side effects like `{set}` happen in a deterministic order),
   then the handler runs on plain strings.
3. If there's no handler but a variable with that name exists, the
   variable's value is the output. This is why `{score}` reads a variable
   directly.
4. If there's no handler or variable but a `tagStore` returns contents for
   the name, the contents are a stored template, and they execute as one.
5. Otherwise the tag is unknown. In `ignore` mode it renders as its
   literal source text (recovered via the node's span), and in `strict`
   mode the render throws.

### Expansions

Two things turn literal text back into an executable template: `{eval}`,
which renders its argument and then executes the result, and stored tags
from a `tagStore`, whose contents are template source. Both go through one
renderer function (`renderExpansion`), and each expansion counts against
`maxIterations` (default 100), so mutually recursive stored tags or
self-evaluating variables end the render with a `RenderError` instead of
looping.

The renderer enforces `maxDepth` on every tag entry, and `maxOutputLength`
while output accumulates (after each handler result and each
concatenation), so a template can't build a huge intermediate string before
the final check would catch it. A handler that can grow its input, as
`{replace}` and `{replaceregex}` do, counts the growth itself while it builds
the result.

`maxWork` bounds time. `renderSegment` charges the length of every segment it
renders, and `renderTag` charges one unit per call, so the cost of each handler
is paid for by the arguments it receives.

## Registries and entry points

A registry is two maps, normal and lazy handlers, built with
`createRegistry`. There are two entry points with different defaults:

- `@thesharks/tagscript` (`index.ts`): the full registry, including
  `{fetch}` (as a lazy handler, so its URL argument renders before the
  request goes out).
- `@thesharks/tagscript/web` (`web.ts`): the browser-safe registry,
  everything except `{fetch}`. This is what the documentation's live
  playground imports, straight from source via a Vite alias.

Pass a custom registry to `render` when your application needs a different
set of handlers.

## Adding a built-in tag

1. Write the handler in the matching `tags/` file (or a new one). A normal
   handler is `(ctx, args, limits) => string | Promise<string>`. Use a lazy
   handler only when you need control over whether arguments render.
2. Register it in `default-registry.ts`. That covers both entry points.
   Only Node-specific tags (like `{fetch}`) are added separately in
   `index.ts`.
3. Add tests in `packages/tagscript/test`. The public API tests assert the
   public exports, so new exports need updating there too.
4. Document it in both the [tag reference](/tagscript/tags/) and the
   package README.

Handlers must not throw on bad input. By convention they return an empty
string or an `Error: ...` message, matching JagTag behavior. Reserve
exceptions for limit violations.
