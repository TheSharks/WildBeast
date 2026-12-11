/** Thrown for input the calculator cannot evaluate; the message is not shown to users. */
export class MathError extends Error {
  public constructor(
    public readonly reason: 'syntax' | 'unknown' | 'depth',
    detail: string,
  ) {
    super(detail)
    this.name = 'MathError'
  }
}

const CONSTANTS: Record<string, number> = {
  pi: Math.PI,
  e: Math.E,
  tau: 2 * Math.PI,
}

const FUNCTIONS: Record<string, (...values: number[]) => number> = {
  abs: Math.abs,
  ceil: Math.ceil,
  floor: Math.floor,
  round: Math.round,
  sqrt: Math.sqrt,
  cbrt: Math.cbrt,
  exp: Math.exp,
  ln: Math.log,
  log: Math.log10,
  log2: Math.log2,
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  min: Math.min,
  max: Math.max,
}

const MAX_DEPTH = 64
const TOKEN =
  /\s*(?:(\d+(?:\.\d*)?(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?)|([a-z][a-z0-9]*)|(\*\*|[-+*/%^(),]))/gy

type Token =
  | { type: 'number'; value: number }
  | { type: 'name'; value: string }
  | { type: 'symbol'; value: string }

function tokenize(input: string): Token[] {
  const text = input.toLowerCase().replace(/×/g, '*').replace(/÷/g, '/')
  const tokens: Token[] = []
  let position = 0
  while (position < text.length) {
    if (/^\s*$/.test(text.slice(position))) break
    TOKEN.lastIndex = position
    const match = TOKEN.exec(text)
    if (!match) throw new MathError('syntax', `Unexpected input at ${position}`)
    if (match[1] !== undefined)
      tokens.push({ type: 'number', value: Number(match[1]) })
    else if (match[2] !== undefined)
      tokens.push({ type: 'name', value: match[2] })
    else
      tokens.push({ type: 'symbol', value: match[3] === '**' ? '^' : match[3] })
    position = TOKEN.lastIndex
  }
  return tokens
}

/**
 * Evaluate an arithmetic expression: `+ - * / % ^`, parentheses, the
 * constants `pi`, `e` and `tau`, and the functions in `FUNCTIONS`. The input
 * is parsed, never executed as code.
 */
export function evaluate(input: string): number {
  const tokens = tokenize(input)
  let index = 0
  let depth = 0

  const peek = () => tokens[index]
  const isSymbol = (value: string) => {
    const token = peek()
    return token?.type === 'symbol' && token.value === value
  }
  const expect = (value: string) => {
    if (!isSymbol(value)) throw new MathError('syntax', `Expected ${value}`)
    index += 1
  }

  function expression(): number {
    let left = term()
    while (isSymbol('+') || isSymbol('-')) {
      const operator = (tokens[index++] as { value: string }).value
      const right = term()
      left = operator === '+' ? left + right : left - right
    }
    return left
  }

  function term(): number {
    let left = unary()
    while (isSymbol('*') || isSymbol('/') || isSymbol('%')) {
      const operator = (tokens[index++] as { value: string }).value
      const right = unary()
      left =
        operator === '*'
          ? left * right
          : operator === '/'
            ? left / right
            : left % right
    }
    return left
  }

  // Unary minus binds looser than a power, so -2^2 is -4.
  function unary(): number {
    if (isSymbol('-')) {
      index += 1
      return -unary()
    }
    if (isSymbol('+')) {
      index += 1
      return unary()
    }
    return power()
  }

  function power(): number {
    const base = primary()
    if (!isSymbol('^')) return base
    index += 1
    // Right-associative, and the exponent may carry its own sign.
    return base ** unary()
  }

  function primary(): number {
    const token = tokens[index++]
    if (!token) throw new MathError('syntax', 'Unexpected end of input')
    if (token.type === 'number') return token.value
    if (token.type === 'name') {
      if (isSymbol('(')) {
        const fn = FUNCTIONS[token.value]
        if (!fn) throw new MathError('unknown', token.value)
        return fn(...group())
      }
      const constant = CONSTANTS[token.value]
      if (constant === undefined) throw new MathError('unknown', token.value)
      return constant
    }
    if (token.value === '(') {
      index -= 1
      const values = group()
      if (values.length !== 1) throw new MathError('syntax', 'Unexpected comma')
      return values[0]
    }
    throw new MathError('syntax', `Unexpected ${token.value}`)
  }

  /** A parenthesized, comma-separated list of expressions. */
  function group(): number[] {
    expect('(')
    depth += 1
    if (depth > MAX_DEPTH) throw new MathError('depth', 'Nested too deeply')
    const values = [expression()]
    while (isSymbol(',')) {
      index += 1
      values.push(expression())
    }
    expect(')')
    depth -= 1
    return values
  }

  const result = expression()
  if (index < tokens.length)
    throw new MathError('syntax', 'Unexpected trailing input')
  return result
}
