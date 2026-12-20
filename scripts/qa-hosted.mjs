#!/usr/bin/env node
// Signed-out QA against the hosted MCP: discovery, docs tools and embed
// builders, with requests phrased in English, French, Spanish, and German.
// Usage: node scripts/qa-hosted.mjs [url]   (default: production)
import short from 'short-uuid'

const URL_ = process.argv[2] || 'https://mcp.audiodelivery.net/mcp'
let sessionId
let nextId = 1
const results = []

async function rpc(method, params, { notify = false } = {}) {
  const body = notify ? { jsonrpc: '2.0', method, params } : { jsonrpc: '2.0', id: nextId++, method, params }
  const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }
  if (sessionId) headers['mcp-session-id'] = sessionId
  const res = await fetch(URL_, { method: 'POST', headers, body: JSON.stringify(body) })
  sessionId = res.headers.get('mcp-session-id') || sessionId
  if (notify) return { status: res.status }
  const text = await res.text()
  const json = res.headers.get('content-type')?.includes('event-stream')
    ? JSON.parse(text.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5)).pop())
    : JSON.parse(text)
  return { status: res.status, json }
}
const call = async (name, args) => {
  const { status, json } = await rpc('tools/call', { name, arguments: args })
  const text = (json.result?.content || []).map((c) => c.text || '').join('\n')
  return { status, isError: !!json.result?.isError || !!json.error, text, json }
}
function check(label, ok, info = '') {
  results.push({ label, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${!ok && info ? `\n      ${String(info).slice(0, 300)}` : ''}`)
}

const init = await rpc('initialize', {
  protocolVersion: '2025-06-18',
  capabilities: {},
  clientInfo: { name: 'adn-qa', version: '1' },
})
check('initialize', init.status === 200 && !!init.json.result?.serverInfo, JSON.stringify(init.json).slice(0, 200))
await rpc('notifications/initialized', {}, { notify: true })

const tools = (await rpc('tools/list', {})).json.result?.tools || []
check(`tools/list returns 75 tools (got ${tools.length})`, tools.length === 75)
const prompts = (await rpc('prompts/list', {})).json.result?.prompts || []
check(`prompts/list returns 6 prompts (got ${prompts.length})`, prompts.length === 6)

// Docs search: the same intent in four languages should land on the right page.
const searches = [
  ['en', 'show a preview to everyone and the full track after purchase', /gated-playback|preview/],
  ['fr', 'mettre un aperçu sur la page et la version complète après achat', /gated-playback|preview/],
  ['es', 'vista previa para todos y la versión completa después de comprar', /gated-playback|preview/],
  ['de', 'Hörprobe für alle und die Vollversion nach dem Kauf', /gated-playback|preview/],
  ['fr', 'changer les couleurs du lecteur', /--adn-|player|theme|color/i],
  ['es', 'transcribir un episodio de podcast', /transcri/i],
  ['de', 'wie viele Wiedergaben hatte mein Album letzten Monat', /usage|plays|report/i],
  ['en', 'which metric counts listens', /usage\/plays|play session/i],
]
for (const [lang, q, re] of searches) {
  const r = await call('adn_search_docs', { query: q })
  check(`search_docs [${lang}] "${q}"`, !r.isError && re.test(r.text), r.text.slice(0, 200))
}

// Guides
for (const topic of ['gated-playback', 'transcription', 'web-components', 'output-types']) {
  const r = await call('adn_get_guide', { topic })
  check(`get_guide ${topic}`, !r.isError && r.text.length > 500, r.text.slice(0, 200))
}
const wc = await call('adn_get_guide', { topic: 'web-components' })
check('web-components guide documents adn-ended / isPreview', /adn-ended/.test(wc.text) && /isPreview/.test(wc.text))

// Embed builders work signed out and use current names.
const pl = await call('adn_build_player_embed', {
  scope: 'collection',
  id: '00000000-0000-4000-8000-000000000000',
  // Shaped like a real key (org prefix + secret); never sent to the API.
  api_key: short.createTranslator().fromUUID('00000000-0000-4000-8000-000000000000') + 'qaPlaceholderSecret',
  outputs: ['preview'],
  locale: 'fr',
  theme: 'dark',
  accent_color: '#ff5500',
})
check('player embed builds signed out', !pl.isError, pl.text.slice(0, 300))
let html = ''
try { html = JSON.parse(pl.text).html || '' } catch { html = pl.text }
check('player embed uses outputs= (not variants=)', /outputs="preview"/.test(html) && !/variants="/.test(html), html.slice(0, 400))
check('player embed passes locale', /locale="fr"/.test(html), html.slice(0, 400))
for (const [tool, lang] of [['adn_build_uploader_embed', 'es'], ['adn_build_recorder_embed', 'de']]) {
  const r = await call(tool, { locale: lang, upload_session_id: '00000000-0000-4000-8000-000000000000' })
  check(`${tool} builds signed out (${lang})`, !r.isError && /<audiodn-/.test(r.text), r.text.slice(0, 300) || JSON.stringify(r.json).slice(0, 300))
}

// Live tools must ask for sign-in, not crash.
const live = await call('adn_list_tracks', {})
check('live tool signed out asks for sign-in', /sign|auth|OAuth|401/i.test(live.text + JSON.stringify(live.json.error || '')), JSON.stringify(live.json).slice(0, 300))

const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} passed`)
process.exit(failed.length ? 1 : 0)
