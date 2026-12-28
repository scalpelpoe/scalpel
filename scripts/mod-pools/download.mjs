// Gets the sources from their hosts.

import fs from 'node:fs'
import path from 'node:path'

const MAX_DOWNLOADS = 8
const TIMEOUT = 120_000
/** How long to wait before the second try, and before the third. There is no fourth. */
const WAITS = [2_000, 10_000]
const LONGEST_WAIT = 60_000

/** The token is for the rate limit of GitHub's API, and no other host gets it. */
export const requestHeaders = (url, token) => ({
  'User-Agent': 'Scalpel-ModPools',
  ...(token && new URL(url).host === 'api.github.com' ? { Authorization: `Bearer ${token}` } : {}),
})

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** What the Retry-After of an answer asks for, in milliseconds: it has seconds or a date. 0 for anything else. */
function askedWait(res) {
  const value = res.headers.get('Retry-After') ?? ''
  const wait = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now()
  return Math.min(Math.max(wait || 0, 0), LONGEST_WAIT)
}

/** `isTemporary` tells that another try can work, so the source isn't gone. */
const failure = (message, fields) => Object.assign(new Error(message), fields)

async function request(url) {
  let res
  try {
    res = await fetch(url, {
      headers: requestHeaders(url, process.env.GITHUB_TOKEN),
      signal: AbortSignal.timeout(TIMEOUT),
    })
    if (res.ok) return await res.text()
  } catch (error) {
    // No answer, or half of one
    throw failure(`${error.message} for ${url}`, { isTemporary: true, wait: 0 })
  }
  const { status } = res
  const isTemporary = status === 429 || status >= 500
  throw failure(`HTTP ${status} for ${url}`, { status, isTemporary, wait: askedWait(res) })
}

/** Asks up to three times. With `takesRefusal`, a 429 is an answer: the caller has something else to use. */
async function requestWithRetries(url, { takesRefusal }) {
  for (const wait of WAITS) {
    try {
      return await request(url)
    } catch (error) {
      if (!error.isTemporary || (takesRefusal && error.status === 429)) throw error
      await sleep(Math.max(wait, error.wait))
    }
  }
  return request(url)
}

/** A function that downloads a URL as text, at most MAX_DOWNLOADS at once. `cacheDir` keeps the files for local runs. */
export function createDownloader(cacheDir) {
  let active = 0
  const waiting = []

  async function download(url, options) {
    while (active >= MAX_DOWNLOADS) await new Promise((resolve) => waiting.push(resolve))
    active++
    try {
      return await requestWithRetries(url, options)
    } finally {
      active--
      waiting.shift()?.()
    }
  }

  return async function get(url, options = {}) {
    if (!cacheDir) return download(url, options)
    const name = url.replace('https://', '').replace(/[?=]/g, '_').replace(/\/$/, '/index.html')
    const file = path.join(cacheDir, name)
    if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8')
    const body = await download(url, options)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    // Rename so an interrupted run can't leave half a file in the cache
    fs.writeFileSync(`${file}.part`, body)
    fs.renameSync(`${file}.part`, file)
    return body
  }
}
