#!/usr/bin/env node
// Nightly run of the Modc App Store's catalog (see catalog.mjs). Run from the Modc-app-store workflow:
//
//   node tools/app-catalog/build.mjs --store <Modc-app-store checkout> --official <app-store checkout> \
//     --runtipi <runtipi-appstore checkout> --awesome <awesome-selfhosted-data checkout> \
//     [--github] [--limit 25] [--min-stars 200] [--smoke] [--dry-run]
//
// --github     also searches GitHub's "self-hosted" topic (needs GITHUB_TOKEN)
// --smoke      starts each new app with Docker and keeps it only if its web page answers
// --dry-run    writes nothing, prints what it would add
// --no-pin     leaves image tags as written (for a trial run without Docker)
//
// It writes one folder per app (omarchy-app.yml, docker-compose.yml, exports.sh), removes listings it
// added whose project is gone, and leaves a summary in .catalog/last-run.md for the commit.
import {execFile} from 'node:child_process'
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises'
import os from 'node:os'
import {join} from 'node:path'
import {promisify} from 'node:util'
import YAML from 'yaml'

import {SUBMITTER, candidatesFromAwesome, candidatesFromGithub, isListed, planCatalog, readRuntipi, readStore} from './catalog.mjs'

const exec = promisify(execFile)
const arg = (name, fallback = null) => {
	const i = process.argv.indexOf(`--${name}`)
	return i > 0 ? process.argv[i + 1] : fallback
}
const flag = (name) => process.argv.includes(`--${name}`)
const store = arg('store')
if (!store) {
	console.error('--store <Modc-app-store checkout> is required')
	process.exit(2)
}
const limit = Number(arg('limit', 25))
const minStars = Number(arg('min-stars', 200))
const dry = flag('dry-run')
const RETRY_AFTER = 14 * 86_400_000

// What's listed already, in the App Store's order: the official store, Runtipi, then Modc's own.
const official = arg('official') ? await readStore(arg('official')) : []
const runtipi = arg('runtipi') ? await readRuntipi(arg('runtipi')) : []
const modc = await readStore(store)
const people = modc.filter((a) => !a.auto)
const owned = modc.filter((a) => a.auto)
const known = [
	{url: 'official', apps: official},
	{url: 'runtipi', apps: runtipi},
	{url: 'modc', apps: people},
]

// Candidates.
let candidates = arg('awesome') ? await candidatesFromAwesome(arg('awesome'), {minStars}) : []
if (flag('github')) candidates = [...candidates, ...candidatesFromGithub(await searchGithub(minStars))]

// A repository turned down lately isn't fetched again until it's had time to change.
const stateDir = join(store, '.catalog')
const rejectedFile = join(stateDir, 'rejected.json')
const before = JSON.parse(await readFile(rejectedFile, 'utf8').catch(() => '{}'))
const now = Date.now()
const skip = new Set(Object.entries(before).filter(([, r]) => now - Date.parse(r.at) < RETRY_AFTER).map(([repo]) => repo.toLowerCase()))
for (const a of owned) skip.delete(String(a.listing.repo ?? '').replace(/^https:\/\/github\.com\//, '').toLowerCase())

const work = await mkdtemp(join(os.tmpdir(), 'modc-catalog-'))
const {added, rejected} = await planCatalog({candidates, known, owned, fetchRepo, pin: flag('no-pin') ? async (i) => i : pin, now, limit, skip})
let kept = added
if (flag('smoke') && !dry) {
	kept = []
	for (const a of added) {
		const ok = await smoke(a).catch((e) => (console.error(`${a.id}: ${e.message}`), false))
		if (ok) kept.push(a)
		else rejected.push({repo: a.listing.repo.replace(/^https:\/\/github\.com\//, ''), reason: 'its web page didn’t answer when started'})
	}
}

// Listings the catalog added whose project is no longer a candidate (archived, gone from the lists).
const stillThere = new Set(candidates.map((c) => `https://github.com/${c.repo}`.toLowerCase()))
// And ones a person has since listed (in the official store, Runtipi or Modc): theirs is the one kept.
const gone = owned.filter((a) => !stillThere.has(String(a.listing.repo ?? '').toLowerCase()) || isListed(known, a))

const report = [
	`# Catalog run ${new Date(now).toISOString().slice(0, 10)}`,
	'',
	`${candidates.length} candidates; ${kept.filter((a) => !a.updated).length} new, ${kept.filter((a) => a.updated).length} refreshed, ${gone.length} removed, ${rejected.length} turned down.`,
	'',
	...kept.filter((a) => !a.updated).map((a) => `- New: ${a.listing.name} (${a.listing.repo})`),
	...gone.map((a) => `- Removed: ${a.name} (its project is archived or no longer listed)`),
]
console.log(report.join('\n'))
if (dry) {
	for (const r of rejected) console.log(`  skipped ${r.repo}: ${r.reason}`)
	process.exit(0)
}

for (const a of kept) {
	const dir = join(store, a.id)
	await mkdir(dir, {recursive: true})
	await writeFile(join(dir, 'omarchy-app.yml'), YAML.stringify(a.listing))
	await writeFile(join(dir, 'docker-compose.yml'), a.compose)
	if (a.exports) await writeFile(join(dir, 'exports.sh'), a.exports)
	else await rm(join(dir, 'exports.sh'), {force: true})
}
for (const a of gone) {
	const listing = YAML.parse(await readFile(join(store, a.id, 'omarchy-app.yml'), 'utf8').catch(() => '{}'))
	if (listing?.submitter === SUBMITTER) await rm(join(store, a.id), {recursive: true, force: true})
}
const next = Object.fromEntries(Object.entries(before).filter(([, r]) => now - Date.parse(r.at) < RETRY_AFTER))
for (const r of rejected) if (r.reason !== 'already listed') next[r.repo] = {reason: r.reason, at: new Date(now).toISOString()}
await mkdir(stateDir, {recursive: true})
await writeFile(rejectedFile, `${JSON.stringify(next, null, '\t')}\n`)
await writeFile(join(stateDir, 'last-run.md'), `${report.join('\n')}\n`)
await rm(work, {recursive: true, force: true})

// ---- helpers --------------------------------------------------------------------------------------

async function searchGithub(stars) {
	const token = process.env.GITHUB_TOKEN
	if (!token) throw new Error('--github needs GITHUB_TOKEN')
	const items = []
	for (let page = 1; page <= 10; page++) {
		const q = encodeURIComponent(`topic:self-hosted stars:>=${stars} archived:false`)
		const res = await fetch(`https://api.github.com/search/repositories?q=${q}&sort=stars&per_page=100&page=${page}`, {headers: {authorization: `Bearer ${token}`, accept: 'application/vnd.github+json'}})
		if (!res.ok) break
		const body = await res.json()
		items.push(...(body.items ?? []))
		if ((body.items ?? []).length < 100) break
		await new Promise((r) => setTimeout(r, 2500)) // search allows 30 requests a minute
	}
	return items
}

// Only the file list and the few files read are downloaded, not the whole repository.
async function fetchRepo(repo) {
	const dir = join(work, repo.replace('/', '__'))
	await exec('git', ['clone', '-q', '--depth', '1', '--filter=blob:none', '--no-checkout', `https://github.com/${repo}`, dir], {timeout: 120_000})
	const {stdout} = await exec('git', ['-C', dir, 'ls-tree', '-r', '--name-only', 'HEAD'], {maxBuffer: 1 << 26})
	const paths = stdout.split('\n').filter(Boolean)
	const cache = new Map()
	const all = new Set(paths)
	const read = (p) => {
		if (!all.has(p)) return null
		return cache.get(p) ?? null
	}
	// Read the compose files and env examples up front (read() is synchronous for catalog.mjs).
	for (const p of paths.filter((p) => /(^|\/)((docker-)?compose[\w.-]*\.ya?ml|[\w.-]*\.env[\w.-]*|\.env)$/i.test(p) && p.split('/').length <= 3)) {
		const {stdout: text} = await exec('git', ['-C', dir, 'show', `HEAD:${p}`], {maxBuffer: 1 << 22}).catch(() => ({stdout: null}))
		if (text != null) cache.set(p, text)
	}
	const tags = await exec('git', ['ls-remote', '--tags', '--refs', `https://github.com/${repo}`], {timeout: 60_000}).then(({stdout}) => stdout.split('\n').map((l) => l.split('refs/tags/')[1]).filter((t) => t && /^v?\d+(\.\d+)+$/.test(t)), () => [])
	const version = tags.sort((a, b) => b.replace(/^v/, '').localeCompare(a.replace(/^v/, ''), undefined, {numeric: true}))[0]?.replace(/^v/, '')
	return {paths, read, version}
}

// The image as it is today, by digest (tag kept so people can read it): pinned, and a changed digest
// tomorrow is the app's update.
async function pin(image) {
	if (/@sha256:[a-f0-9]{64}$/.test(image)) return image
	const {stdout} = await exec('docker', ['buildx', 'imagetools', 'inspect', image, '--format', '{{json .Manifest.Digest}}'], {timeout: 60_000})
	const digest = JSON.parse(stdout.trim())
	if (!/^sha256:[a-f0-9]{64}$/.test(digest)) return null
	const ref = /:[^/:]+$/.test(image) ? image : `${image}:latest`
	return `${ref}@${digest}`
}

// Starts the app on its own with Docker and asks its web page for an answer, then removes it.
async function smoke(a) {
	const dir = await mkdtemp(join(work, `${a.id}-`))
	const doc = YAML.parse(a.compose)
	const web = a.listing.web
	const port = 30_000 + Math.floor(Math.random() * 9000)
	const svc = doc.services[web.service]
	svc.ports = [...(svc.ports ?? []).filter((p) => !String(typeof p === 'object' ? p.target : p).endsWith(`:${web.port}`)), `127.0.0.1:${port}:${web.port}`]
	await writeFile(join(dir, 'docker-compose.yml'), YAML.stringify(doc))
	const env = {...process.env, APP_DATA_DIR: dir, APP_ID: a.id, TZ: 'UTC', PUID: '1000', PGID: '1000', APP_DOMAIN: 'localhost', APP_PASSWORD: 'smoke-test-password', APP_SEED: 'smoke'}
	if (a.exports) {
		const script = `derive_entropy() { printf "%s" "$1" | sha256sum | cut -c1-64; }\n${a.exports}\nenv -0`
		const {stdout} = await exec('bash', ['-c', script], {env})
		for (const pair of stdout.split('\0')) if (pair.includes('=')) env[pair.slice(0, pair.indexOf('='))] = pair.slice(pair.indexOf('=') + 1)
	}
	const project = `catalog-${a.id}`
	try {
		await exec('docker', ['compose', '-p', project, '-f', join(dir, 'docker-compose.yml'), 'up', '-d', '--quiet-pull'], {env, timeout: 600_000})
		for (let i = 0; i < 60; i++) {
			const status = await fetch(`http://127.0.0.1:${port}/`, {redirect: 'manual', signal: AbortSignal.timeout(5000)}).then((r) => r.status, () => 0)
			if (status && status < 500) return true
			await new Promise((r) => setTimeout(r, 3000))
		}
		return false
	} finally {
		await exec('docker', ['compose', '-p', project, '-f', join(dir, 'docker-compose.yml'), 'down', '-v', '--remove-orphans'], {env, timeout: 180_000}).catch(() => {})
		await exec('sudo', ['rm', '-rf', dir]).catch(() => rm(dir, {recursive: true, force: true}).catch(() => {}))
	}
}
