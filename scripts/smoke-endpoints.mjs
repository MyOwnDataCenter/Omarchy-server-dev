#!/usr/bin/env node
// Signs in to a running My Own Data Center and calls every read-only endpoint (query) with no input.
// Reports each one that crashed (HTTP 500 with INTERNAL_SERVER_ERROR) or took longer than the limit.
// Answers such as "not available on this computer" or "bad input" are fine: the point is that
// nothing throws or hangs on a computer that lacks Linux-only parts (macOS, a bare VM, CI).
//
//   node scripts/smoke-endpoints.mjs --url http://127.0.0.1:7780 --user NAME --password PASS [--timeout 30000] [--only home]
//
// Exit 0 when nothing crashed or hung, 1 otherwise.
import {parseArgs} from 'node:util'
import {ALLOWED} from '../server/app.mjs'

const {values} = parseArgs({
	options: {
		url: {type: 'string', default: 'http://127.0.0.1:7780'},
		user: {type: 'string'},
		password: {type: 'string'},
		timeout: {type: 'string', default: '30000'},
		only: {type: 'string'},
		verbose: {type: 'boolean', default: false},
	},
})
if (!values.user || !values.password) {
	console.error('Usage: smoke-endpoints.mjs --url URL --user NAME --password PASS')
	process.exit(2)
}
const base = values.url.replace(/\/$/, '')
const limit = Number(values.timeout) || 30_000

const login = await fetch(`${base}/api/auth/login`, {
	method: 'POST',
	headers: {'content-type': 'application/json', origin: base, 'x-omarchy-server': '1'},
	body: JSON.stringify({username: values.user, password: values.password}),
})
if (login.status !== 200) {
	console.error(`Sign-in failed: HTTP ${login.status} ${await login.text()}`)
	process.exit(1)
}
const cookie = (login.headers.getSetCookie?.() ?? [login.headers.get('set-cookie') ?? ''])
	.map((c) => c.split(';')[0])
	.filter(Boolean)
	.join('; ')

const queries = Object.entries(ALLOWED)
	.filter(([, kind]) => kind === 'query')
	.map(([name]) => name)
	.filter((name) => !values.only || name.startsWith(values.only))

const bad = []
let ok = 0
for (const name of queries) {
	const started = Date.now()
	let status = 0
	let code = ''
	let message = ''
	try {
		const res = await fetch(`${base}/api/rpc/${name}`, {headers: {cookie, origin: base, 'x-omarchy-server': '1'}, signal: AbortSignal.timeout(limit)})
		status = res.status
		const body = await res.json().catch(() => ({}))
		code = body?.error?.code ?? ''
		message = body?.error?.message ?? ''
	} catch (error) {
		bad.push({name, why: error.name === 'TimeoutError' ? `no answer in ${limit} ms` : error.message})
		continue
	}
	const ms = Date.now() - started
	if (status >= 500 && (code === 'INTERNAL_SERVER_ERROR' || !code)) bad.push({name, why: `HTTP ${status} ${code} ${message}`.trim()})
	else ok++
	if (values.verbose) console.log(`${String(status).padEnd(4)} ${String(ms).padStart(6)} ms  ${name}${code ? `  ${code}: ${message}` : ''}`)
}

console.log(`${ok} of ${queries.length} read-only endpoints answered without crashing.`)
for (const b of bad) console.log(`  FAIL ${b.name}: ${b.why}`)
process.exit(bad.length ? 1 : 0)
