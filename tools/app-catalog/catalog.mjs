// The Modc App Store's nightly catalog: self-hosted apps found on GitHub (awesome-selfhosted's list and
// GitHub's "self-hosted" topic), turned into store listings the same way the App Store reads any store.
//
// One rule above all: one app, one listing. A candidate is skipped when the official store, Runtipi,
// or a listing a person wrote in Modc already has it, using the same check the App Store uses
// (sameAppKeys / withoutDuplicates in omarchyd/apps.mjs), so the catalog and the App Store can never
// disagree about what is a duplicate.
//
// Listings the catalog writes say `submitter: modc-catalog`. It owns those and nothing else: a listing
// a person wrote is never changed, and a person can take one over by changing its submitter.
import {readFile, readdir} from 'node:fs/promises'
import {join} from 'node:path'
import YAML from 'yaml'

import {importComposePlan, mainImage, sameAppKeys, withoutDuplicates} from '../../omarchyd/apps.mjs'
import {convertRuntipiApp} from '../../omarchyd/runtipi-store.mjs'

export const SUBMITTER = 'modc-catalog'
export const CAUTION = 'Added automatically from its project on GitHub. Not reviewed by a person yet.'
const RESERVED = (p) => p === 7780 || p === 2021 || (p >= 40_000 && p <= 49_999)

// ---- what's already listed ----------------------------------------------------------------------

/** Listings in a store folder: {id, name, image, port, listing, auto}. */
export async function readStore(dir) {
	const out = []
	let names = []
	try {
		names = await readdir(dir, {withFileTypes: true})
	} catch {
		return out
	}
	for (const e of names) {
		if (!e.isDirectory() || e.name.startsWith('.')) continue
		try {
			const listing = YAML.parse(await readFile(join(dir, e.name, 'omarchy-app.yml'), 'utf8')) ?? YAML.parse(await readFile(join(dir, e.name, 'umbrel-app.yml'), 'utf8'))
			const compose = await readFile(join(dir, e.name, 'docker-compose.yml'), 'utf8').catch(() => '')
			if (!listing?.id) continue
			out.push({id: String(listing.id), name: String(listing.name ?? listing.id), image: mainImage(compose, listing.web?.service), port: Number(listing.port) || null, listing, auto: listing.submitter === SUBMITTER})
		} catch {
			// a listing that doesn't read is the store's own validator's business
		}
	}
	return out
}

/** Runtipi's apps (apps/<id>/config.json), as the App Store would list them. */
export async function readRuntipi(dir) {
	const out = []
	let names = []
	try {
		names = await readdir(join(dir, 'apps'), {withFileTypes: true})
	} catch {
		return out
	}
	for (const e of names) {
		if (!e.isDirectory()) continue
		try {
			const config = JSON.parse(await readFile(join(dir, 'apps', e.name, 'config.json'), 'utf8'))
			const converted = convertRuntipiApp(config, await readFile(join(dir, 'apps', e.name, 'docker-compose.yml'), 'utf8'), {arch: 'amd64'})
			if (converted) out.push({id: converted.listing.id, name: converted.listing.name, image: mainImage(converted.compose, converted.listing.web?.service), port: converted.listing.port ?? null})
		} catch {
			// not an app
		}
	}
	return out
}

// ---- where candidates come from -----------------------------------------------------------------

const githubRepo = (url) => /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i.exec(String(url ?? '').trim())?.slice(1, 3).join('/') ?? null

/** awesome-selfhosted-data's software/*.yml: free, maintained, has a Docker image, code on GitHub. */
export async function candidatesFromAwesome(dir, {minStars = 100} = {}) {
	const out = []
	for (const f of await readdir(join(dir, 'software'))) {
		if (!f.endsWith('.yml')) continue
		let s
		try {
			s = YAML.parse(await readFile(join(dir, 'software', f), 'utf8'))
		} catch {
			continue
		}
		const repo = githubRepo(s?.source_code_url)
		if (!repo || s.archived === true || s.depends_3rdparty === true) continue
		if (!(s.platforms ?? []).includes('Docker')) continue
		if ((s.stargazers_count ?? 0) < minStars) continue
		out.push({
			repo,
			name: String(s.name),
			description: String(s.description ?? ''),
			website: /^https:\/\//.test(s.website_url ?? '') ? s.website_url : `https://github.com/${repo}`,
			tags: s.tags ?? [],
			stars: s.stargazers_count ?? 0,
			icon: /^https:\/\//.test(s.icon_url ?? '') ? s.icon_url : null,
			source: 'awesome-selfhosted',
		})
	}
	return out
}

/** GitHub search results (topic:self-hosted), as candidates. */
export function candidatesFromGithub(items) {
	return (items ?? [])
		.filter((r) => r && !r.archived && !r.fork && r.full_name)
		.map((r) => ({
			repo: r.full_name,
			name: prettyName(r.name),
			description: String(r.description ?? ''),
			website: /^https:\/\//.test(r.homepage ?? '') ? r.homepage : r.html_url,
			tags: r.topics ?? [],
			stars: r.stargazers_count ?? 0,
			icon: null,
			source: 'github',
		}))
}
const prettyName = (n) => String(n).replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())

// awesome-selfhosted's tags (and GitHub topics), in the App Store's categories.
const CATEGORY_RULES = [
	[/photo|image|gallery/i, 'photography'],
	[/media|stream|music|audio|video|podcast|e-?book|comic/i, 'media'],
	[/money|budget|finance|invoice|account/i, 'finance'],
	[/generative|llm|\bai\b|machine learning|chatgpt|ollama/i, 'ai'],
	[/automation|home assistant|iot|internet of things|workflow/i, 'automation'],
	[/communication|social|forum|chat|mail|video conferenc|xmpp|matrix/i, 'social'],
	[/game/i, 'gaming'],
	[/dns|proxy|vpn|network|monitoring|status|remote access|federated identity|identity/i, 'networking'],
	[/software development|developer|git|ci\b|api|database|low-code|ide/i, 'developer'],
	[/file|document|note|wiki|knowledge|bookmark|archiv|backup|office|pastebin|calendar|recipe|task|project management|password/i, 'files'],
	[/crypto|bitcoin|blockchain/i, 'crypto'],
]
export function categoryFor(tags) {
	for (const t of tags ?? []) for (const [re, c] of CATEGORY_RULES) if (re.test(String(t))) return c
	return 'files'
}

// ---- a repository's compose file ----------------------------------------------------------------

const COMPOSE_NAME = /(^|\/)(docker-)?compose(\.[\w-]+)?\.ya?ml$/i
/** The compose file to use out of a repository's files (paths), best first. */
export function composeChoices(paths) {
	const files = paths.filter((p) => COMPOSE_NAME.test(p) && p.split('/').length <= 3 && !/(^|\/)(test|tests|e2e|dev|example|examples|\.github)\//i.test(p))
	const score = (p) => {
		const name = p.split('/').pop().toLowerCase()
		const variant = name.replace(/^(docker-)?compose\.?/, '').replace(/\.ya?ml$/, '') // "dev-azure", "prod", ""
		let s = p.split('/').length * 10 // nearer the top is better
		if (/(^|[.-])(dev|development|ci|test|tests|build|local|override|debug|azure|aws|gcp|cluster|example|sample|e2e|mock|demo)([.-]|$)/.test(variant)) s += 100
		else if (/(^|[.-])(prebuilt|prod|production|release|image|images|ghcr|hub|standalone)([.-]|$)/.test(variant)) s -= 5
		else if (variant) s += 20 // some other variant: after the plain file
		return s
	}
	return files.sort((a, b) => score(a) - score(b) || a.localeCompare(b))
}

// Settings from the project's example file (KEY=value, # comments).
export function parseEnvExample(text) {
	const out = {}
	for (const line of String(text ?? '').split(/\r?\n/)) {
		const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line)
		if (!m) continue
		let v = m[2]
		if (/^(['"]).*\1$/.test(v)) v = v.slice(1, -1)
		else v = v.replace(/\s+#.*$/, '')
		out[m[1]] = v
	}
	return out
}
const SECRET_NAME = /(SECRET|PASSWORD|PASSWD|_PASS$|^PASS$|TOKEN|SALT|_KEY$|^KEY$|API_KEY|ENCRYPTION|JWT|SESSION)/i
const LOGIN_PASSWORD = /(ADMIN|USER|ROOT|INITIAL|DEFAULT|OWNER|SUPERUSER|LOGIN|AUTH)_?(PASS|PASSWORD|PASSWD)$/i
const LOGIN_NAME = /(ADMIN|USER|ROOT|INITIAL|DEFAULT|OWNER|SUPERUSER|LOGIN|AUTH)_?(EMAIL|MAIL|USER|USERNAME|NAME|LOGIN)$/i
// A database's or mail server's own account isn't the one you sign in with.
const SERVICE_ACCOUNT = /^(DB|DATABASE|POSTGRES|PG|MYSQL|MARIADB|REDIS|MONGO|SMTP|MAIL|EMAIL_HOST|S3|MINIO|CLICKHOUSE|RABBITMQ|ELASTIC|LDAP)/i
const PLACEHOLDER = /^(|change[-_ ]?me.*|changeit|replace[-_ ]?me.*|your[-_ ].*|<.*>|xxx+|secret|password|example.*|generate.*|random.*|super[-_]?secret.*|.*_here|todo)$/i

/**
 * A repository's compose file as one the App Store can install: env_file settings written in from the
 * project's example file, secrets made per server (exports.sh), named volumes kept in the app's own
 * folder. Returns {text, exports, access: [what it asks for], reason (why it can't)}.
 */
export function adaptCompose(text, {read = () => null, dir = ''} = {}) {
	let doc
	try {
		doc = YAML.parse(String(text ?? ''), {maxAliasCount: 50, logLevel: 'silent', merge: true})
	} catch {
		return {reason: 'its compose file isn’t valid YAML'}
	}
	const services = doc?.services
	if (!services || typeof services !== 'object' || !Object.keys(services).length) return {reason: 'its compose file has no services'}
	const exportsLines = new Map()
	const access = []
	const secretFor = (name) => {
		if (!exportsLines.has(name)) exportsLines.set(name, `v="$(derive_entropy "app-\${APP_ID}-${name}")"; export ${name}="\${v:0:32}"`)
		return `\${${name}}`
	}
	// The password you sign in with is the app's own password, shown on its page (deterministicPassword).
	let login = null
	const loginFor = (name) => {
		if (!login?.password && LOGIN_PASSWORD.test(name) && !SERVICE_ACCOUNT.test(name)) login = {...(login ?? {}), password: name}
		if (login?.password !== name) return null
		exportsLines.set(name, `export ${name}="$APP_PASSWORD"`)
		return `\${${name}}`
	}
	// A default written into the file for a secret ("${SECRET:-mysecret}") would be the same on every server.
	const unsafeDefaults = (v) => String(v).replace(/\$\{([A-Za-z_][A-Za-z0-9_]*):?-([^}]*)\}/g, (m, name, def) => (SECRET_NAME.test(name) && (PLACEHOLDER.test(def.trim()) || def.length < 24) ? (loginFor(name) ?? secretFor(name)) : m))
	const envValue = (k, v) => {
		if (SECRET_NAME.test(k) && PLACEHOLDER.test(String(v ?? '').trim())) return loginFor(k) ?? secretFor(k)
		if (LOGIN_NAME.test(k) && !SERVICE_ACCOUNT.test(k) && v && !/\$\{/.test(v)) login = {...(login ?? {}), username: login?.username ?? v}
		return unsafeDefaults(v)
	}
	const named = new Set(Object.keys(doc.volumes ?? {}))
	// Compose fills ${NAME} from a .env next to the file; projects ship an example of it.
	const near = (f) => read((dir ? `${dir}/` : '') + f)
	const projectEnv = parseEnvExample(['.env.example', '.env.sample', 'example.env', '.env.dist', '.env.template'].map(near).find((t) => t != null) ?? '')
	for (const [name, svc] of Object.entries(services)) {
		if (!svc || typeof svc !== 'object') return {reason: `${name} isn’t a service`}
		if (svc.build || !svc.image) return {reason: `${name} is built from source`}
		if (svc.extends) return {reason: `${name} uses extends:`}
		if (svc.privileged) return {reason: `${name} runs privileged`}
		if (svc.network_mode === 'host' || svc.pid === 'host' || svc.ipc === 'host') return {reason: `${name} uses the server’s network or processes`}
		if (Array.isArray(svc.devices) && svc.devices.length) return {reason: `${name} needs devices`}
		const caps = (svc.cap_add ?? []).map((c) => String(c).toUpperCase().replace(/^CAP_/, ''))
		if (caps.some((c) => c === 'SYS_ADMIN' || c === 'ALL')) return {reason: `${name} asks for full system permissions`}
		if (caps.length) access.push(`${name} uses the ${caps.join(', ')} permission${caps.length > 1 ? 's' : ''}, as its project’s own compose file does`)
		// Settings: the environment written out, and env_file read from the project's example file.
		const env = {}
		for (const f of [].concat(svc.env_file ?? [])) {
			const path = typeof f === 'string' ? f : f?.path
			if (!path) continue
			const base = path.replace(/^\.\//, '')
			const example = [`${base}.example`, `${base}.sample`, `${base}.dist`, `${base}.template`, base.replace(/\.env$/, 'example.env'), base.replace(/\.env$/, '.env.example')].map((p) => read((dir ? `${dir}/` : '') + p)).find((t) => t != null)
			if (example == null) {
				if (typeof f === 'object' && f?.required === false) continue
				return {reason: `${name} reads ${path}, and the project has no example of it`}
			}
			Object.assign(env, parseEnvExample(example))
		}
		const own = Array.isArray(svc.environment)
			? Object.fromEntries(svc.environment.map((e) => String(e)).map((e) => (e.includes('=') ? [e.slice(0, e.indexOf('=')), e.slice(e.indexOf('=') + 1)] : [e, env[e] ?? ''])))
			: svc.environment && typeof svc.environment === 'object'
				? svc.environment
				: {}
		const merged = {...env, ...own}
		delete svc.env_file
		if (Object.keys(merged).length) svc.environment = Object.fromEntries(Object.entries(merged).map(([k, v]) => [k, envValue(k, v === null ? '' : String(v))]))
		// Folders: the engine socket and folders outside the app aren't for an app found automatically.
		if (Array.isArray(svc.volumes)) {
			const vols = []
			for (const v of svc.volumes) {
				const src = String(typeof v === 'string' ? v.split(':')[0] : (v?.source ?? ''))
				if (/docker\.sock|podman\.sock/.test(src)) return {reason: `${name} needs the container engine`}
				if (src.startsWith('/') || src.startsWith('~') || src.startsWith('$')) {
					if (/^\/etc\/localtime$|^\/etc\/timezone$/.test(src)) continue // the time zone comes from TZ
					return {reason: `${name} uses a folder on the server (${src})`}
				}
				// A named volume lives in the app's own folder, like everything else it keeps.
				if (typeof v === 'string' && named.has(src)) vols.push(`\${APP_DATA_DIR}/data/${src}${v.slice(src.length)}`)
				else if (v && typeof v === 'object' && v.type === 'volume' && named.has(src)) vols.push({...v, type: 'bind', source: `\${APP_DATA_DIR}/data/${src}`})
				else vols.push(v)
			}
			svc.volumes = vols
		}
		if (svc.container_name) delete svc.container_name
	}
	delete doc.volumes
	delete doc.version
	delete doc.name
	for (const k of Object.keys(doc)) if (k.startsWith('x-')) delete doc[k]
	// Anything still asking for a setting with no value and no default can't be filled in.
	// ${NAME} and ${NAME:?message} need a value; ${NAME:-default} has one.
	const wanted = [...new Set([...flat(doc).replace(/\$\$/g, '').matchAll(/\$\{([A-Za-z_][A-Za-z0-9_]*)(?::?\?[^}]*)?\}/g)].map((m) => m[1]))].filter((v) => !exportsLines.has(v) && !PROVIDED.has(v))
	for (const v of wanted) {
		if (SECRET_NAME.test(v) && PLACEHOLDER.test(String(projectEnv[v] ?? '').trim())) loginFor(v) ?? secretFor(v)
		else if (projectEnv[v] !== undefined && projectEnv[v] !== '') exportsLines.set(v, `export ${v}=${shellQuote(projectEnv[v])}`)
	}
	const unresolved = wanted.filter((v) => !exportsLines.has(v))
	if (unresolved.length) return {reason: `it needs settings this catalog can’t fill in (${[...new Set(unresolved)].slice(0, 3).join(', ')})`}
	return {text: flat(doc), exports: exportsLines.size ? `${[...exportsLines.values()].join('\n')}\n` : '', access, ...(login?.password ? {login: {username: login.username ?? null}} : {})}
}
// Written out in full: no YAML anchors, which some readers of the file don't follow.
export const flat = (doc) => YAML.stringify(doc, {aliasDuplicateObjects: false})
const shellQuote = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`
const PROVIDED = new Set(['APP_DATA_DIR', 'APP_ID', 'APP_DOMAIN', 'APP_PROXY_PORT', 'TZ', 'SERVER_IP', 'HOME', 'PUID', 'PGID', 'APP_PASSWORD', 'APP_SEED', 'DEVICE_HOSTNAME', 'DEVICE_DOMAIN_NAME'])

// The service that is the app itself: named like it or running its image, not the database beside it.
const INFRA = /^(postgres|postgresql|mysql|mariadb|mongo|mongodb|redis|valkey|keydb|memcached|clickhouse|minio|elasticsearch|opensearch|meilisearch|rabbitmq|nats|kafka|zookeeper|etcd|azurite|mailhog|mailpit|adminer|pgadmin|traefik|caddy|nginx|certbot|watchtower|dozzle)$/
/**
 * The service that is the app itself: one running the project's own image (its owner's or its name in
 * the image), with a port. A compose file that only starts databases or test tools for developers is
 * not a way to run the app. Returns {service, port} or null.
 */
export function webServiceOf(text, c) {
	let services = {}
	try {
		services = YAML.parse(text, {merge: true, logLevel: 'silent'})?.services ?? {}
	} catch {
		return null
	}
	const [owner, repo] = c.repo.toLowerCase().split('/')
	const words = [...new Set([owner, repo, String(c.name).toLowerCase()].map((w) => w.replace(/[^a-z0-9]+/g, '')).filter((w) => w.length >= 3))]
	const image = (s) => String(s?.image ?? '').toLowerCase().replace(/@.*$/, '').replace(/:[^/:]*$/, '')
	const own = (s) => {
		const img = image(s).replace(/[^a-z0-9/]+/g, '')
		return !INFRA.test(img.split('/').pop()) && words.some((w) => img.split('/').some((part) => part.includes(w)))
	}
	// Mail catchers, docs sites and chat ports aren't the app's web page.
	const NOT_WEB = /(^|[^a-z])(smtp|mail|maildev|mailcatcher|catcher|imap|docs|irc|turn|coturn)([^a-z]|$)/i
	const NOT_WEB_PORTS = new Set([25, 110, 143, 465, 587, 993, 995, 1025, 2525, 5432, 3306, 6379, 6667, 6697, 27017])
	const portsOf = (s) => (Array.isArray(s?.ports) ? s.ports : []).map((p) => Number(String(typeof p === 'object' ? p.target : p).split('/')[0].split(':').pop())).filter((n) => Number.isInteger(n) && n > 0 && !NOT_WEB_PORTS.has(n))
	const candidates = Object.entries(services).filter(([n, s]) => own(s) && !NOT_WEB.test(n) && !NOT_WEB.test(image(s)) && portsOf(s).length)
	if (!candidates.length) return null
	// A service named like a web page first, never a worker or a one-off job.
	const score = ([n]) => {
		const parts = n.toLowerCase().split(/[^a-z0-9]+/)
		if (parts.some((p) => /^(worker|workers|cron|scheduler|queue|migrate|migrations|init|setup|job|jobs|beat|celery|sidekiq)$/.test(p))) return 3
		if (parts.some((p) => /^(web|webapp|app|frontend|front|ui|www|dashboard)$/.test(p))) return 0
		if (parts.includes('server')) return 0.5
		if (words.some((w) => n.toLowerCase().replace(/[^a-z0-9]+/g, '') === w)) return 1
		return 2
	}
	const pick = [...candidates].sort((a, b) => score(a) - score(b))[0]
	const ports = portsOf(pick[1])
	// Plain HTTP over 443: the sign-in gateway talks to the app over HTTP.
	const port = ports.find((p) => p !== 443 && p !== 8443) ?? null
	return port ? {service: pick[0], port} : null
}

// ---- listings -------------------------------------------------------------------------------------

/** A port for the listing: the project's own if no listed app has it, otherwise the next free one. */
export function pickPort(preferred, taken) {
	let p = Number.isInteger(preferred) && preferred >= 1024 && !RESERVED(preferred) ? preferred : 10_000
	for (let n = 0; n < 60_000; n++, p = p >= 65_535 ? 10_000 : p + 1) if (!taken.has(p) && !RESERVED(p) && p >= 1024) return p
	return null
}

export function listingFor(c, plan, {port, addedAt, icon, version, access, login}) {
	const owner = c.repo.split('/')[0]
	return {
		manifestVersion: 1,
		id: plan.listing.id,
		name: c.name,
		tagline: (c.description.split(/(?<=\.)\s/)[0] || c.name).replace(/\.$/, '').slice(0, 120),
		icon: icon ?? c.icon ?? `https://github.com/${owner}.png?size=256`,
		category: categoryFor(c.tags),
		version: String(version ?? 'latest'),
		port,
		...(plan.listing.web ? {web: plan.listing.web} : {}),
		description: c.description || `${c.name}, from ${c.repo} on GitHub.`,
		developer: owner,
		website: c.website,
		repo: `https://github.com/${c.repo}`,
		submitter: SUBMITTER,
		addedAt,
		caution: CAUTION,
		...(access?.length ? {extraAccess: `${access.join('. ')}.`} : {}),
		...(login ? {deterministicPassword: true, ...(login.username ? {defaultUsername: String(login.username)} : {})} : {}),
		stars: c.stars,
	}
}

// ---- the run ------------------------------------------------------------------------------------

/**
 * Decide what the catalog adds this run. `known` is every listing that already exists, in the App
 * Store's order (official, Runtipi, Modc's own); each candidate that is new gets a listing, unless the
 * same app is already in one of them or in this run.
 *   fetchRepo(repo) → {paths: string[], read(path) → text|null, version?} | null
 *   pin(image) → image pinned to a digest (or null when it can't be found)
 */
export async function planCatalog({candidates, known, owned = [], fetchRepo, pin = async (i) => i, now = Date.now(), limit = 25, skip = new Set()}) {
	const added = []
	const rejected = []
	const takenPorts = new Set([...known.flatMap((s) => s.apps.map((a) => a.port)), ...owned.map((a) => a.port)].filter(Number.isInteger))
	const takenIds = new Set([...known.flatMap((s) => s.apps.map((a) => a.id)), ...owned.map((a) => a.id)])
	const ownedByRepo = new Map(owned.map((a) => [String(a.listing?.repo ?? '').toLowerCase(), a]))
	const seenRepo = new Set()
	for (const c of [...candidates].sort((a, b) => b.stars - a.stars)) {
		if (added.length >= limit) break
		const repoKey = `https://github.com/${c.repo}`.toLowerCase()
		if (seenRepo.has(repoKey) || skip.has(c.repo.toLowerCase())) continue
		seenRepo.add(repoKey)
		const mine = ownedByRepo.get(repoKey)
		// The same app already listed (by id, name or image, as the App Store sees it): leave it there.
		const probe = {id: c.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''), name: c.name}
		if (!mine && dup([...known, {url: 'catalog', apps: added.map((a) => a.entry)}], probe)) {
			rejected.push({repo: c.repo, reason: 'already listed'})
			continue
		}
		const fetched = await fetchRepo(c.repo).catch(() => null)
		if (!fetched) {
			rejected.push({repo: c.repo, reason: 'couldn’t read the repository'})
			continue
		}
		// The first compose file that runs the project's own image with a web page, and that can be adapted.
		let adapted = null
		let web = null
		let lastReason = 'no compose file'
		for (const path of composeChoices(fetched.paths)) {
			const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''
			const a = adaptCompose(fetched.read(path), {read: fetched.read, dir})
			if (a.reason) {
				lastReason = a.reason
				continue
			}
			const w = webServiceOf(a.text, c)
			if (!w) {
				lastReason = 'its compose file doesn’t run the project’s own image with a web page'
				continue
			}
			adapted = a
			web = w
			break
		}
		if (!adapted) {
			rejected.push({repo: c.repo, reason: lastReason})
			continue
		}
		let plan
		try {
			plan = importComposePlan(adapted.text, {name: c.name, webService: web.service, webPort: web.port})
		} catch (e) {
			rejected.push({repo: c.repo, reason: e.message})
			continue
		}
		if (!plan.listing.web) {
			rejected.push({repo: c.repo, reason: 'it has no web page'})
			continue
		}
		// Every image pinned to what it is today; tomorrow's run pins again, which is how it updates.
		let pinned = true
		for (const svc of Object.values(plan.compose.services)) {
			const to = await pin(svc.image).catch(() => null)
			if (!to) pinned = false
			else svc.image = to
		}
		if (!pinned) {
			rejected.push({repo: c.repo, reason: 'an image couldn’t be found'})
			continue
		}
		const id = mine?.id ?? uniqueId(plan.id, takenIds)
		plan.listing.id = id
		const entry = {id, name: c.name, image: mainImage(flat(plan.compose), plan.listing.web.service)}
		if (!mine && dup([...known, {url: 'catalog', apps: added.map((a) => a.entry)}], entry)) {
			rejected.push({repo: c.repo, reason: 'already listed'})
			continue
		}
		const port = mine?.port ?? pickPort(plan.preferredPort, takenPorts)
		if (!port) {
			rejected.push({repo: c.repo, reason: 'no free port'})
			continue
		}
		takenIds.add(id)
		takenPorts.add(port)
		const listing = listingFor(c, plan, {port, addedAt: mine?.listing?.addedAt ?? new Date(now).toISOString(), version: fetched.version, access: adapted.access, login: adapted.login})
		added.push({id, entry, listing, compose: flat(plan.compose), exports: adapted.exports, updated: !!mine})
	}
	return {added, rejected}
}
/** Whether `app` is already in one of `stores`, as the App Store would see it. */
export function isListed(stores, app) {
	return dup(stores, app)
}
function dup(stores, app) {
	const all = [...stores, {url: '\0candidate', apps: [app]}]
	return withoutDuplicates(all).at(-1).apps.length === 0
}
function uniqueId(base, taken) {
	let id = base
	for (let n = 2; taken.has(id); n++) id = `${base.slice(0, 58)}-${n}`
	return id
}
// For tests and the command line.
export {sameAppKeys}
