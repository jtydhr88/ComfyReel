const FUNCS = {
  max: Math.max,
  min: Math.min,
  abs: Math.abs,
  floor: Math.floor,
  ceil: Math.ceil,
  sqrt: Math.sqrt,
  pow: Math.pow,
  int: Math.trunc,
  float: Number,
  round: (x, digits) => (digits === undefined ? roundHalfEven(x) : Math.round(x * 10 ** digits) / 10 ** digits),
}

export function roundHalfEven(x) {
  const floor = Math.floor(x)
  const diff = x - floor
  if (Math.abs(diff - 0.5) > 1e-9) return Math.round(x)
  return floor % 2 === 0 ? floor : floor + 1
}

const pyMod = (a, b) => a - b * Math.floor(a / b)

function tokenize(src) {
  const tokens = []
  const re = /\s*(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+|[A-Za-z_][A-Za-z0-9_]*|\*\*|\/\/|==|!=|<=|>=|[-+*/%(),<>])/gy
  let m
  let at = 0
  while (at < src.length) {
    re.lastIndex = at
    m = re.exec(src)
    if (!m) {
      if (/^\s*$/.test(src.slice(at))) break
      throw new Error(`bad expression near "${src.slice(at)}"`)
    }
    tokens.push(m[1])
    at = re.lastIndex
  }
  return tokens
}

export function evaluate(src, vars = {}) {
  const tokens = tokenize(String(src))
  let i = 0
  const peek = () => tokens[i]
  const take = (t) => {
    if (t && tokens[i] !== t) throw new Error(`expected ${t} in "${src}"`)
    return tokens[i++]
  }
  const atom = () => {
    const t = take()
    if (t === '(') {
      const v = compare()
      take(')')
      return v
    }
    if (t === '-') return -unary()
    if (/^[\d.]/.test(t)) return Number(t)
    if (peek() === '(') {
      take('(')
      const args = []
      while (peek() !== ')') {
        args.push(compare())
        if (peek() === ',') take(',')
      }
      take(')')
      const fn = FUNCS[t]
      if (!fn) throw new Error(`unknown function ${t}`)
      return fn(...args)
    }
    if (t === 'True') return 1
    if (t === 'False') return 0
    if (!(t in vars)) throw new Error(`unknown name ${t}`)
    return Number(vars[t])
  }
  const power = () => {
    const base = atom()
    if (peek() === '**') {
      take('**')
      return base ** unary()
    }
    return base
  }
  const unary = () => (peek() === '-' ? (take('-'), -unary()) : peek() === '+' ? (take('+'), unary()) : power())
  const term = () => {
    let v = unary()
    for (;;) {
      const op = peek()
      if (op === '*') { take(); v *= unary() }
      else if (op === '/') { take(); v /= unary() }
      else if (op === '//') { take(); v = Math.floor(v / unary()) }
      else if (op === '%') { take(); v = pyMod(v, unary()) }
      else return v
    }
  }
  const sum = () => {
    let v = term()
    for (;;) {
      const op = peek()
      if (op === '+') { take(); v += term() }
      else if (op === '-') { take(); v -= term() }
      else return v
    }
  }
  const compare = () => {
    const v = sum()
    const op = peek()
    if (!['<', '>', '<=', '>=', '==', '!='].includes(op)) return v
    take()
    const r = sum()
    return Number({ '<': v < r, '>': v > r, '<=': v <= r, '>=': v >= r, '==': v === r, '!=': v !== r }[op])
  }
  const value = compare()
  if (i !== tokens.length) throw new Error(`trailing input in "${src}"`)
  return value
}
