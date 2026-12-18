import { request as httpsRequest } from 'node:https'
import { createRequire } from 'node:module'
import { text } from 'node:stream/consumers'

const pkg = createRequire(import.meta.url)('../../package.json') as {
  version: string
  homepage: string
  repository: { url: string }
}

const PRODUCT = `WildBeast/${pkg.version}`
const REPOSITORY = pkg.repository.url.replace(/\.git$/, '')

/** Identifiable UA so API operators can contact us about traffic. */
const USER_AGENT = `${PRODUCT} (+${pkg.homepage}; +${REPOSITORY};)`

/**
 * A User-Agent for a service that asks for its own contact detail, such as
 * an account name on that service. The repository URL follows the detail.
 */
export function userAgentWith(contact: string): string {
  return `${PRODUCT} (${contact}; +${REPOSITORY})`
}

const REQUEST_TIMEOUT_MS = 10_000
const MAX_REDIRECTS = 5

export interface RequestOptions {
  /** Replaces the default User-Agent. */
  userAgent?: string
}

interface Exchange extends RequestOptions {
  accept: string
  body?: unknown
  allowNotFound?: boolean
}

interface Reply {
  status: number
  body: string
}

function send(
  url: string,
  exchange: Exchange,
  signal: AbortSignal,
  redirects = 0,
): Promise<Reply> {
  const payload =
    exchange.body === undefined ? undefined : JSON.stringify(exchange.body)
  return new Promise((resolve, reject) => {
    const outgoing = httpsRequest(
      url,
      {
        method: payload === undefined ? 'GET' : 'POST',
        headers: {
          Accept: exchange.accept,
          'User-Agent': exchange.userAgent ?? USER_AGENT,
          ...(payload === undefined
            ? {}
            : { 'Content-Type': 'application/json' }),
        },
        signal,
      },
      (response) => {
        const status = response.statusCode ?? 0
        const { location } = response.headers
        if (
          status >= 300 &&
          status < 400 &&
          location &&
          payload === undefined &&
          redirects < MAX_REDIRECTS
        ) {
          response.resume()
          const target = new URL(location, url).href
          resolve(send(target, exchange, signal, redirects + 1))
          return
        }
        const found = status >= 200 && status < 300
        if (!found && !(exchange.allowNotFound && status === 404)) {
          response.resume()
          reject(new Error(`${url} responded with ${status}`))
          return
        }
        resolve(text(response).then((body) => ({ status, body })))
      },
    )
    outgoing.on('error', reject)
    outgoing.end(payload)
  })
}

/** One request with a deadline that covers redirects and the body. */
function request(url: string, exchange: Exchange): Promise<Reply> {
  return send(url, exchange, AbortSignal.timeout(REQUEST_TIMEOUT_MS))
}

export async function fetchJson<T>(
  url: string,
  options?: RequestOptions,
): Promise<T> {
  const reply = await request(url, { accept: 'application/json', ...options })
  return JSON.parse(reply.body) as T
}

/** `fetchJson` for services that answer "no such thing" with a 404. */
export async function fetchJsonIfFound<T>(url: string): Promise<T | undefined> {
  const reply = await request(url, {
    accept: 'application/json',
    allowNotFound: true,
  })
  return reply.status === 404 ? undefined : (JSON.parse(reply.body) as T)
}

export async function postJson<T>(url: string, body: unknown): Promise<T> {
  const reply = await request(url, { accept: 'application/json', body })
  return JSON.parse(reply.body) as T
}

export async function fetchText(url: string): Promise<string> {
  return (await request(url, { accept: 'text/plain' })).body
}
