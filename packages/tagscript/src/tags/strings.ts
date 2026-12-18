import { RenderError } from '../runtime/errors.js'
import { outputLimitError } from '../runtime/limits.js'
import { consumeRegexBudget, isRegexSafe } from '../runtime/regex-safety.js'
import type { Limits, TagHandler } from '../types.js'

export const upperHandler: TagHandler = (_ctx, args) =>
  (args[0] ?? '').toUpperCase()
export const lowerHandler: TagHandler = (_ctx, args) =>
  (args[0] ?? '').toLowerCase()
export const lengthHandler: TagHandler = (_ctx, args) =>
  String((args[0] ?? '').length)

/**
 * Counts replacement text while a replace builds its result. One call can
 * insert the replacement once per match, so the result can pass the output
 * limit by orders of magnitude before the renderer sees it.
 */
function replacementBudget(limits: Limits): (length: number) => void {
  let used = 0
  return (length) => {
    used += length
    if (used > limits.maxOutputLength) throw outputLimitError(limits)
  }
}

/**
 * Expand the `$` patterns of a replacement for one match, as
 * String.prototype.replace does, counting every inserted piece.
 */
function expandReplacement(
  template: string,
  match: string,
  captures: (string | undefined)[],
  offset: number,
  text: string,
  named: Record<string, string | undefined> | undefined,
  spend: (length: number) => void,
): string {
  // Literal text is counted between patterns, so a pattern costs what it
  // expands to and not also its own characters.
  let literalFrom = 0
  const expanded = template.replace(
    /\$(?:([$&`'])|(\d\d?)|<([^>]*)>)/g,
    (
      token,
      symbol: string | undefined,
      digits: string | undefined,
      name: string | undefined,
      at: number,
    ) => {
      let piece = token
      if (symbol === '$') piece = '$'
      else if (symbol === '&') piece = match
      else if (symbol === '`') piece = text.slice(0, offset)
      else if (symbol === "'") piece = text.slice(offset + match.length)
      else if (digits !== undefined) {
        // $12 is group 12 when it exists, otherwise group 1 followed by "2".
        const one = Number(digits[0])
        if (Number(digits) >= 1 && Number(digits) <= captures.length) {
          piece = captures[Number(digits) - 1] ?? ''
        } else if (one >= 1 && one <= captures.length) {
          piece = (captures[one - 1] ?? '') + digits.slice(1)
        }
      } else if (name !== undefined && named) {
        piece = named[name] ?? ''
      }
      spend(at - literalFrom + piece.length)
      literalFrom = at + token.length
      return piece
    },
  )
  spend(template.length - literalFrom)
  return expanded
}

export const replaceHandler: TagHandler = (_ctx, args, limits) => {
  let text: string | undefined
  let search: string | undefined
  let replacement: string | undefined

  // Require both markers so native args starting with with:/in: aren't misread.
  // The first argument is never a marker: in native syntax it is the text.
  const withIndex = args.findIndex((a, i) => i > 0 && a.startsWith('with:'))
  const inIndex = args.findIndex((a, i) => i > 0 && a.startsWith('in:'))

  if (withIndex >= 0 && inIndex >= 0) {
    // JagTag syntax
    search = args[0]
    replacement = args[withIndex].slice(5)
    text = args[inIndex].slice(3)
  } else {
    // TagScript syntax (backwards compatible)
    ;[text, search, replacement] = args
  }

  // Empty search is a no-op (avoids replaceAll inter-char insertion).
  if (!search) return text ?? ''
  // A function replacer keeps the replacement literal: `$&` stays `$&`.
  const literal = replacement ?? ''
  const spend = replacementBudget(limits)
  return (text ?? '').replaceAll(search, () => {
    spend(literal.length)
    return literal
  })
}

const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' })

export const reverseHandler: TagHandler = (_ctx, args) => {
  const text = args[0] ?? ''
  return Array.from(segmenter.segment(text))
    .map((segment) => segment.segment)
    .reverse()
    .join('')
}

export const urlHandler: TagHandler = (_ctx, args) => {
  try {
    return encodeURIComponent(args[0] ?? '')
  } catch (error) {
    throw new RenderError(
      `Invalid URL encoding: ${error instanceof Error ? error.message : String(error)}`,
    )
  }
}

export const substringHandler: TagHandler = (_ctx, args) => {
  const [text, startStr, endStr] = args
  const textValue = text ?? ''
  const start = parseInt(startStr ?? '0', 10)
  const end = endStr ? parseInt(endStr, 10) : undefined
  // Slice semantics: no arg swapping, negatives count from end.
  return end !== undefined
    ? textValue.slice(start, end)
    : textValue.slice(start)
}

// Handles real newlines and literal \n (JagTag compat).
export const onelineHandler: TagHandler = (_ctx, args) =>
  (args[0] ?? '').replace(/\r\n|[\r\n]|\\n/g, ' ')

export const hashHandler: TagHandler = (_ctx, args) => {
  const text = args[0] ?? ''
  // Java-style hashCode for JagTag parity.
  let hash = 0
  for (let i = 0; i < text.length; i++) {
    hash = (hash << 5) - hash + text.charCodeAt(i)
    hash = hash & hash // Convert to 32-bit integer
  }
  return String(hash)
}

export const replaceregexHandler: TagHandler = async (
  ctx,
  args,
  limits: Limits,
) => {
  // Supports TagScript and JagTag (with:/in:) forms.
  let text: string | undefined
  let pattern: string | undefined
  let replacement: string | undefined

  // Both markers required, and never in the first argument (mirrors
  // replaceHandler).
  const withIndex = args.findIndex((a, i) => i > 0 && a.startsWith('with:'))
  const inIndex = args.findIndex((a, i) => i > 0 && a.startsWith('in:'))

  if (withIndex >= 0 && inIndex >= 0) {
    // JagTag syntax
    pattern = args[0]
    replacement = args[withIndex].slice(5)
    text = args[inIndex].slice(3)
  } else {
    // TagScript syntax
    ;[text, pattern, replacement] = args
  }

  if (!text || !pattern) return text ?? ''

  if (pattern.length > limits.regexPatternLength) {
    throw new RenderError('Regex pattern too long')
  }

  if (text.length > limits.maxRegexInputLength) {
    throw new RenderError('Input text too long for regex operation')
  }

  // Parses /body/flags form.
  const match = pattern.match(/^\/(.+)\/([gimsuy]*)$/)

  let patternBody: string
  let flags: string

  if (match) {
    ;[, patternBody, flags] = match
  } else {
    // Bare string means global pattern.
    patternBody = pattern
    flags = 'g'
  }

  let regex: RegExp
  try {
    regex = new RegExp(patternBody, flags)
  } catch (error) {
    if (error instanceof Error) {
      throw new RenderError(`Invalid regex: ${error.message}`)
    }
    throw new RenderError('Invalid regex: Unknown error')
  }

  // Fail closed: only patterns the configured checker verifies run.
  consumeRegexBudget(ctx, limits)
  if (!(await isRegexSafe(ctx, patternBody, flags))) {
    throw new RenderError('Potentially unsafe regex pattern')
  }

  const template = replacement ?? ''
  const spend = replacementBudget(limits)
  const source = text
  return source.replace(regex, (match: string, ...rest: unknown[]) => {
    // Replacer arguments end with the offset, the whole string, and a groups
    // object when the pattern has named groups.
    const named =
      typeof rest.at(-1) === 'object'
        ? (rest.pop() as Record<string, string | undefined>)
        : undefined
    rest.pop()
    const offset = rest.pop() as number
    return expandReplacement(
      template,
      match,
      rest as (string | undefined)[],
      offset,
      source,
      named,
      spend,
    )
  })
}
