/**
 * dsh-wallet-meter host half.
 *
 * Owns (host-plane, shared by every session):
 *  - per-session, per-provider token accounting harvested from the 'llm/stream'
 *    waterfall (official DeepSeek bucket vs. every other provider bucket);
 *  - a global DeepSeek account balance cache (official Get User Balance
 *    endpoint via native fetch, refreshed every 60s);
 *  - persistence of the token ledger under DSH_HOME/storages/wallet-meter.json;
 *  - the /api/wallet-meter routes the browser capsule polls.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

export const name = 'wallet-meter'
export const inject = ['webServer']

const OFFICIAL = 'deepseek-official'
const BALANCE_URL = 'https://api.deepseek.com/user/balance'
const STORE_PATH = join(process.env.DSH_HOME ?? join(homedir(), '.dsh'), 'storages', 'wallet-meter.json')
const BALANCE_REFRESH_MS = 60_000
const SAVE_DELAY_MS = 500

// ---------------------------------------------------------------- helpers
function finite(v) {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0
}
function emptyCounters() {
  return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0 }
}
function totalsOf(models) {
  const t = emptyCounters()
  for (const m of Object.values(models)) {
    t.input += m.input
    t.output += m.output
    t.cacheRead += m.cacheRead
    t.cacheWrite += m.cacheWrite
    t.reasoning += m.reasoning
  }
  return t
}
function mergeModels(target, source) {
  for (const key of Object.keys(source)) {
    if (key === '__proto__' || key === 'prototype' || key === 'constructor') continue
    const counters = source[key]
    if (target[key] === undefined) target[key] = emptyCounters()
    target[key].input += finite(counters.input)
    target[key].output += finite(counters.output)
    target[key].cacheRead += finite(counters.cacheRead)
    target[key].cacheWrite += finite(counters.cacheWrite)
    target[key].reasoning += finite(counters.reasoning)
  }
}
function normalizeCounters(value) {
  const source = value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {}
  return {
    input: finite(source.input),
    output: finite(source.output),
    cacheRead: finite(source.cacheRead),
    cacheWrite: finite(source.cacheWrite),
    reasoning: finite(source.reasoning),
  }
}
function normalizeModels(value) {
  const source = value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {}
  const models = {}
  for (const [model, counters] of Object.entries(source)) {
    if (model === '__proto__' || model === 'prototype' || model === 'constructor') continue
    models[model] = normalizeCounters(counters)
  }
  return models
}
function loadStore() {
  try {
    const raw = JSON.parse(readFileSync(STORE_PATH, 'utf8'))
    const source = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
    const sessions = {}
    const rawSessions = source.sessions !== null && typeof source.sessions === 'object' && !Array.isArray(source.sessions) ? source.sessions : {}
    for (const [sessionId, value] of Object.entries(rawSessions)) {
      if (sessionId === '__proto__' || sessionId === 'prototype' || sessionId === 'constructor') continue
      const s = value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {}
      sessions[sessionId] = {
        official: { models: normalizeModels(s.official && s.official.models) },
        third: { models: normalizeModels(s.third && s.third.models) },
      }
    }
    return sessions
  } catch {
    return {}
  }
}

let saveTimer = null
let store = loadStore()
function persistStore(logger) {
  if (saveTimer !== null) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
  try {
    mkdirSync(dirname(STORE_PATH), { recursive: true })
    const tmp = STORE_PATH + '.tmp'
    writeFileSync(tmp, JSON.stringify(store))
    renameSync(tmp, STORE_PATH)
  } catch (error) {
    if (logger && typeof logger.warn === 'function') logger.warn('dsh-wallet-meter: failed to persist store: ' + String(error))
  }
}
function scheduleSave(logger) {
  if (saveTimer !== null) return
  saveTimer = setTimeout(() => persistStore(logger), SAVE_DELAY_MS)
}

// ------------------------------------------------------- token accounting
function recordUsage(options, usage) {
  const sessionId = options.sessionId
  const provider = options.provider
  const model = options.model
  if (typeof sessionId !== 'string' || sessionId === '') return
  if (typeof provider !== 'string' || provider === '') return
  if (typeof model !== 'string' || model === '') return
  if (sessionId === '__proto__' || sessionId === 'prototype' || sessionId === 'constructor') return
  if (model === '__proto__' || model === 'prototype' || model === 'constructor') return
  if (store[sessionId] === undefined) store[sessionId] = { official: { models: {} }, third: { models: {} } }
  const entry = store[sessionId]
  const bucket = provider === OFFICIAL ? entry.official : entry.third
  if (bucket.models[model] === undefined) bucket.models[model] = emptyCounters()
  const c = bucket.models[model]
  c.input += finite(usage.inputTokens ?? usage.input)
  c.output += finite(usage.outputTokens ?? usage.output)
  c.cacheRead += finite(usage.cacheReadTokens ?? usage.cacheRead)
  c.cacheWrite += finite(usage.cacheWriteTokens ?? usage.cacheWrite)
  c.reasoning += finite(usage.reasoningTokens ?? usage.reasoning)
}

// ---------------------------------------------------------------- balance
let balance = { fetchedAt: 0, available: false, balances: [], error: '查询中…' }
let balanceRefresh = null

async function performBalanceRefresh(ctx) {
  const creds = ctx.get('credentials')
  if (creds === undefined) {
    balance = { fetchedAt: Date.now(), available: false, balances: [], error: 'credentials 服务不可用' }
    return
  }
  try {
    const resolved = await creds.resolve('DEEPSEEK_API_KEY')
    const key = resolved ? resolved.value : undefined
    if (typeof key !== 'string' || key === '') {
      balance = { fetchedAt: Date.now(), available: false, balances: [], error: '未配置 DEEPSEEK_API_KEY' }
      return
    }
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 15000)
    try {
      const response = await fetch(BALANCE_URL, {
        method: 'GET',
        headers: { authorization: 'Bearer ' + key },
        signal: controller.signal,
      })
      if (!response.ok) throw new Error('HTTP ' + response.status)
      const data = await response.json()
      balance = {
        fetchedAt: Date.now(),
        available: data.is_available === true,
        balances: Array.isArray(data.balance_infos) ? data.balance_infos : [],
        error: null,
      }
    } finally {
      clearTimeout(timer)
    }
  } catch (error) {
    balance = {
      fetchedAt: Date.now(),
      available: false,
      balances: [],
      error: error instanceof Error ? error.message : String(error),
    }
  }
}
function refreshBalance(ctx) {
  if (balanceRefresh !== null) return balanceRefresh
  balanceRefresh = performBalanceRefresh(ctx).finally(() => {
    balanceRefresh = null
  })
  return balanceRefresh
}

function sumBalances(infos) {
  if (!Array.isArray(infos) || infos.length === 0) return 0
  const cny = infos.find((info) => info !== null && info !== undefined && info.currency === 'CNY')
  if (cny !== undefined) {
    const v = Number.parseFloat(cny.total_balance)
    if (Number.isFinite(v)) return v
  }
  if (!infos.every((info) => info !== null && info !== undefined && info.currency === infos[0].currency)) {
    for (const info of infos) {
      const v = Number.parseFloat(info.total_balance)
      if (Number.isFinite(v)) return v
    }
    return 0
  }
  let total = 0
  for (const info of infos) {
    const v = Number.parseFloat(info.total_balance)
    if (Number.isFinite(v)) total += v
  }
  return total
}
function balanceCurrency(infos) {
  if (!Array.isArray(infos)) return null
  const cny = infos.find((info) => info !== null && info !== undefined && info.currency === 'CNY' && Number.isFinite(Number.parseFloat(info.total_balance)))
  if (cny !== undefined) return 'CNY'
  const first = infos.find((info) => info !== null && info !== undefined && Number.isFinite(Number.parseFloat(info.total_balance)))
  return first !== undefined && typeof first.currency === 'string' ? first.currency.toUpperCase() : null
}

function buildSnapshot() {
  const official = { models: {} }
  const third = { models: {} }
  const sessionList = []
  for (const [sessionId, entry] of Object.entries(store)) {
    mergeModels(official.models, entry.official.models)
    mergeModels(third.models, entry.third.models)
    sessionList.push({
      sessionId,
      official: totalsOf(entry.official.models),
      third: totalsOf(entry.third.models),
    })
  }
  sessionList.sort((a, b) => {
    const ta = a.official.input + a.official.output + a.third.input + a.third.output
    const tb = b.official.input + b.official.output + b.third.input + b.third.output
    return tb - ta
  })
  const currency = balanceCurrency(balance.balances)
  return {
    ok: true,
    balance: {
      available: balance.available,
      fetchedAt: balance.fetchedAt,
      balances: balance.balances,
      total: balance.available ? sumBalances(balance.balances) : null,
      currency,
      error: balance.available ? null : balance.error,
    },
    official: { models: official.models, tokens: totalsOf(official.models) },
    third: { models: third.models, tokens: totalsOf(third.models) },
    sessions: sessionList.slice(0, 8),
  }
}

// ------------------------------------------------------------------ routes
function json(res, status, body) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  res.end(JSON.stringify(body))
}

export function apply(ctx, config) {
  const usageTap = (options, next) => {
    const downstream = next()
    return (async function* () {
      let usage = null
      try {
        for await (const chunk of downstream) {
          if (chunk !== null && chunk !== undefined && typeof chunk === 'object' && chunk.type === 'usage' && chunk.usage !== null && chunk.usage !== undefined) {
            usage = chunk.usage
          }
          yield chunk
        }
      } finally {
        if (usage !== null) {
          recordUsage(options, usage)
          scheduleSave(ctx.logger)
        }
      }
    })()
  }
  ctx.on('llm/stream', usageTap, { global: true })

  void refreshBalance(ctx)
  const balanceTimer = setInterval(() => void refreshBalance(ctx), BALANCE_REFRESH_MS)
  if (typeof balanceTimer.unref === 'function') balanceTimer.unref()
  const retries = [2000, 6000, 15000, 30000].map((delay) => {
    const retry = setTimeout(() => {
      if (!balance.available) void refreshBalance(ctx)
    }, delay)
    if (typeof retry.unref === 'function') retry.unref()
    return retry
  })

  const disposeSnapshot = ctx.webServer.register({
    kind: 'exact',
    path: '/api/wallet-meter/snapshot',
    handler: (req, res) => {
      if (req.method !== 'GET') return json(res, 405, { ok: false, error: 'method-not-allowed' })
      return json(res, 200, buildSnapshot())
    },
  })
  const disposeRefresh = ctx.webServer.register({
    kind: 'exact',
    path: '/api/wallet-meter/refresh',
    handler: (req, res) => {
      if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'method-not-allowed' })
      void refreshBalance(ctx).then(() => json(res, 200, buildSnapshot()))
    },
  })

  ctx.effect(() => {
    const disposers = [disposeSnapshot, disposeRefresh]
    return () => {
      clearInterval(balanceTimer)
      for (const r of retries) clearTimeout(r)
      for (const dispose of disposers) dispose()
      if (saveTimer !== null) persistStore(ctx.logger)
    }
  }, 'dsh-wallet-meter: routes')
}
