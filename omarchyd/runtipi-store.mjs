// Runtipi's app store (github.com/runtipi/runtipi-appstore, and forks laid out the same way) as an
// App Store catalog. That repository keeps each app in apps/<id>/ as config.json plus a
// docker-compose.yml written for Runtipi (its Traefik labels, its network, its own variables).
// After each download the store folder gets one listing per app at its top level, the same two
// files (plus exports.sh) every other store app has, so install, permissions, updates and the sign-in
// gateway treat them like any other app. The generated folders are not in Git: the next download
// cleans them and they are written again from the new commit, so the catalog follows Runtipi's.
import {mkdir, readdir, readFile, rm, writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import YAML from 'yaml'

const APP_ID = /^[a-z0-9][a-z0-9-]{0,63}$/
const MARK = '.modc-runtipi'
// Runtipi's variables that this server has under another name or a fixed value.
const SAME = new Set(['APP_DATA_DIR', 'APP_DOMAIN', 'TZ', 'APP_ID'])
// Runtipi's shared media folder, mapped to your own folders by what each part holds: music and
// photos are those folders themselves; podcasts, films, shows and books get a folder inside them.
const MEDIA = [
	[/^\$\{ROOT_FOLDER_HOST\}\/media\/(torrents|downloads)(?=[/:]|$)/, () => '${DOWNLOADS_DIR}'],
	[/^\$\{ROOT_FOLDER_HOST\}\/media\/data\/(torrents|downloads)(?=[/:]|$)/, () => '${DOWNLOADS_DIR}'],
	[/^\$\{ROOT_FOLDER_HOST\}\/media\/data\/music(?=[/:]|$)/, () => '${MUSIC_DIR}'],
	[/^\$\{ROOT_FOLDER_HOST\}\/media\/data\/podcasts(?=[/:]|$)/, () => '${MUSIC_DIR}/podcasts'],
	[/^\$\{ROOT_FOLDER_HOST\}\/media\/data\/(images|photos|pictures)(?=[/:]|$)/, () => '${PICTURES_DIR}'],
	[/^\$\{ROOT_FOLDER_HOST\}\/media\/data\/(movies|tv|videos|shows)(?=[/:]|$)/, (_, k) => (k === 'videos' ? '${VIDEOS_DIR}' : `\${VIDEOS_DIR}/${k}`)],
	[/^\$\{ROOT_FOLDER_HOST\}\/media\/data\/(books|comics|documents)(?=[/:]|$)/, (_, k) => (k === 'documents' ? '${DOCUMENTS_DIR}' : `\${DOCUMENTS_DIR}/${k}`)],
]
const CATEGORY = {network: 'networking', development: 'developer', books: 'files', data: 'files', music: 'media', security: 'networking', utilities: 'utilities'}
const ARCH = {x64: 'amd64', arm64: 'arm64', arm: 'arm'}

/** Whether a downloaded store folder is laid out like Runtipi's (and has no listings of its own). */
export async function isRuntipiStore(dir) {
	try {
		if ((await readdir(dir)).some((n) => n === 'omarchy-app-store.yml' || n === 'umbrel-app-store.yml') && !(await exists(join(dir, MARK)))) return false
		const apps = await readdir(join(dir, 'apps'), {withFileTypes: true})
		for (const e of apps.slice(0, 40)) if (e.isDirectory() && (await exists(join(dir, 'apps', e.name, 'config.json')))) return true
	} catch {
		/* not a Runtipi store */
	}
	return false
}
const exists = (p) => readFile(p).then(() => true, (e) => e.code === 'EISDIR')

// A Runtipi variable left in the file, other than the ones mapped below.
// A ${NAME:-default} has its own value and isn't counted.
const varsIn = (text) => [...String(text).replace(/\$\$/g, '').matchAll(/\$\{([A-Za-z_][A-Za-z0-9_]*)(:?-[^}]*)?\}|\$([A-Za-z_][A-Za-z0-9_]*)/g)].filter((m) => !m[2]).map((m) => m[1] ?? m[3])

/**
 * One Runtipi app → {listing, compose (text), exports (text)}. A listing that can't install here
 * says why in `unsupported`, and is still shown.
 */
export function convertRuntipiApp(config, composeText, {iconBase = null, arch = ARCH[process.arch] ?? process.arch} = {}) {
	const id = String(config?.id ?? '')
	if (!APP_ID.test(id)) return null
	if (config.available === false || config.deprecated === true) return null
	const reasons = []
	const port = Number(config.port)
	const fields = Array.isArray(config.form_fields) ? config.form_fields : []
	const exports = []
	const defined = new Set()
	let password = null
	let username = null
	for (const f of fields) {
		const name = String(f?.env_variable ?? '')
		if (!/^[A-Z_][A-Z0-9_]*$/.test(name)) continue
		defined.add(name)
		if (f.type === 'random') {
			// Its own secret, made from this server's key (the same every time, never stored in the store).
			const len = Math.max(8, Math.min(128, Number(f.min) || 32))
			const parts = len > 64 ? `"$(derive_entropy "app-${id}-${name}")$(derive_entropy "app-${id}-${name}-2")"` : `"$(derive_entropy "app-${id}-${name}")"`
			let size = len
			if (f.encoding === 'base64') size = Math.max(4, Math.floor(len / 4) * 4)
			exports.push(`v=${parts}; export ${name}="\${v:0:${size}}"`)
		} else if (f.default !== undefined && f.default !== null && typeof f.default !== 'object') {
			exports.push(`export ${name}=${shellQuote(String(f.default))}`)
		} else if (f.required && f.type === 'password' && !password) {
			// The one password it asks for: this app's own, shown on its page like other store apps'.
			password = name
			exports.push(`export ${name}="$APP_PASSWORD"`)
		} else if (f.required && f.type === 'text' && !username && /user\s*name|^user$|login/i.test(`${f.label ?? ''} ${name}`)) {
			username = name
			exports.push(`export ${name}=admin`)
		} else if (f.required) {
			reasons.push(String(f.label ?? name).slice(0, 60))
		} else exports.push(`export ${name}=${f.type === 'boolean' ? 'false' : "''"}`)
	}
	let doc
	try {
		doc = YAML.parse(String(composeText ?? ''), {maxAliasCount: 50})
	} catch {
		return null
	}
	const services = doc?.services
	if (!services || typeof services !== 'object' || Array.isArray(services)) return null
	// The web page: the service Runtipi marks as main, or the one it publishes ${APP_PORT} from.
	let web = null
	for (const [name, svc] of Object.entries(services)) {
		if (!svc || typeof svc !== 'object') continue
		const xr = svc['x-runtipi'] ?? {}
		const mapped = (Array.isArray(svc.ports) ? svc.ports : []).map((p) => /^\$\{APP_PORT\}:(\d+)/.exec(String(p))?.[1]).find(Boolean)
		if (xr.is_main || mapped) {
			const inside = Number(xr.internal_port ?? mapped)
			if (Number.isInteger(inside) && inside > 0 && inside < 65536) {
				web = {service: name, port: inside}
				if (xr.is_main) break
			}
		}
	}
	delete doc.version
	for (const k of Object.keys(doc)) if (k.startsWith('x-')) delete doc[k]
	if (doc.networks && typeof doc.networks === 'object') {
		delete doc.networks.tipi_main_network
		if (!Object.keys(doc.networks).length) delete doc.networks
	}
	for (const [name, svc] of Object.entries(services)) {
		if (!svc || typeof svc !== 'object') continue
		for (const k of Object.keys(svc)) if (k.startsWith('x-')) delete svc[k]
		if (svc.labels) {
			const keep = Array.isArray(svc.labels)
				? svc.labels.filter((l) => !/^(traefik|runtipi)\./.test(String(l)))
				: Object.fromEntries(Object.entries(svc.labels).filter(([k]) => !/^(traefik|runtipi)\./.test(k)))
			if (Array.isArray(keep) ? keep.length : Object.keys(keep).length) svc.labels = keep
			else delete svc.labels
		}
		// Other services find this one by its old container name: keep it as a name on the app's network.
		const alias = typeof svc.container_name === 'string' && svc.container_name !== name ? svc.container_name : null
		delete svc.container_name
		let nets = svc.networks
		if (Array.isArray(nets)) nets = Object.fromEntries(nets.map((n) => [String(n), null]))
		if (nets && typeof nets === 'object') {
			if ('tipi_main_network' in nets) {
				delete nets.tipi_main_network
				nets.default = nets.default ?? null
			}
		}
		if (alias && !svc.network_mode) {
			nets = nets && Object.keys(nets).length ? nets : {default: null}
			for (const n of Object.keys(nets)) if (n === 'default' || Object.keys(nets).length === 1) nets[n] = {...(nets[n] ?? {}), aliases: [...new Set([...(nets[n]?.aliases ?? []), alias])]}
		}
		if (nets && Object.keys(nets).length) svc.networks = nets
		else delete svc.networks
		// The web port is published by this server on 127.0.0.1 behind sign-in; its ${APP_PORT} mapping goes.
		if (Array.isArray(svc.ports)) {
			svc.ports = svc.ports.filter((p) => !/^\$\{APP_PORT\}:/.test(String(p)))
			if (!svc.ports.length) delete svc.ports
		}
		if (Array.isArray(svc.volumes)) {
			svc.volumes = svc.volumes.map((v) => {
				const map = (s) => {
					for (const [re, to] of MEDIA) if (re.test(s)) return s.replace(re, to)
					return s.replace(/^\$\{ROOT_FOLDER_HOST\}\/media(?=[/:]|$)/, '${HOME}/Media')
				}
				if (typeof v === 'string') return map(v)
				if (v && typeof v === 'object' && typeof v.source === 'string') return {...v, source: map(v.source)}
				return v
			})
		}
	}
	let text = YAML.stringify(doc)
	text = text
		.replace(/\$\{APP_PROTOCOL(?::?-[^}]*)?\}/g, 'http')
		.replace(/\$\{LOCAL_DOMAIN\}/g, 'local')
		.replace(/\$\{INTERNAL_IP\}/g, '${SERVER_IP}')
		.replace(/\$\{APP_PORT\}/g, Number.isInteger(port) ? String(port) : '${APP_PROXY_PORT}')
		.replace(/\$\{APP_EXPOSED(?::?-[^}]*)?\}/g, 'false')
		.replace(/\$\{(APP_HOST|APP_LOCAL_DOMAIN)\}/g, '${APP_DOMAIN}')
		.replace(/\$\{TIPI_UID\}/g, '${PUID}')
		.replace(/\$\{TIPI_GID\}/g, '${PGID}')
		.replace(/\$\{DNS_IP\}/g, '9.9.9.9')
		.replace(/\$\{NETWORK_INTERFACE\}/g, '0.0.0.0')
	if (/\$\{ROOT_FOLDER_HOST\}/.test(text)) reasons.push('Runtipi’s whole storage folder')
	const unknown = [...new Set(varsIn(text))].filter((v) => !SAME.has(v) && !defined.has(v) && !PROVIDED_HERE.has(v))
	if (unknown.length) reasons.push(...unknown.map((v) => `the ${v} setting`))
	const archs = Array.isArray(config.supported_architectures) ? config.supported_architectures : null
	const archNote = archs && archs.length && !archs.includes(arch) ? `It isn’t made for this server’s processor (${arch}).` : null
	const unsupported = archNote ?? (reasons.length ? `It needs settings you’d enter first (${reasons.slice(0, 4).join(', ')}${reasons.length > 4 ? '…' : ''}), which this App Store can’t ask for yet.` : null)
	const category = (Array.isArray(config.categories) ? config.categories : []).map((c) => CATEGORY[c] ?? c).find((c) => typeof c === 'string' && c !== 'featured') ?? 'utilities'
	const listing = {
		manifestVersion: 1,
		id,
		name: String(config.name ?? id).slice(0, 80),
		tagline: String(config.short_desc ?? '').slice(0, 140),
		category,
		version: String(config.version ?? config.tipi_version ?? ''),
		...(Number.isInteger(port) && port >= 1024 && port < 65536 ? {port} : {}),
		...(web ? {web} : {}),
		developer: String(config.author ?? 'Runtipi').slice(0, 80),
		website: typeof config.website === 'string' && /^https?:\/\//.test(config.website) ? config.website : typeof config.source === 'string' && /^https?:\/\//.test(config.source) ? config.source : '',
		description: String(config.description ?? config.short_desc ?? '').slice(0, 4000),
		...(iconBase ? {icon: `${iconBase}/apps/${id}/metadata/logo.jpg`} : {}),
		...(Number.isFinite(Number(config.created_at)) && Number(config.created_at) > 0 ? {addedAt: new Date(Number(config.created_at)).toISOString()} : {}),
		...(password ? {deterministicPassword: true, ...(username ? {defaultUsername: 'admin'} : {})} : {}),
		...(unsupported ? {unsupported} : {}),
	}
	return {listing, compose: text, exports: exports.length ? `${exports.join('\n')}\n` : ''}
}
// Variables this server gives every app (see composeEnv in apps.mjs).
const PROVIDED_HERE = new Set(['APP_DATA_DIR', 'APP_ID', 'APP_DOMAIN', 'APP_PROXY_PORT', 'TZ', 'SERVER_IP', 'HOME', 'DOWNLOADS_DIR', 'VIDEOS_DIR', 'MUSIC_DIR', 'PICTURES_DIR', 'DOCUMENTS_DIR', 'PUID', 'PGID', 'DEVICE_HOSTNAME', 'DEVICE_DOMAIN_NAME', 'APP_PASSWORD', 'APP_SEED'])
const shellQuote = (s) => `'${s.replace(/'/g, `'\\''`)}'`

/** Raw files of a GitHub repository, for icons. */
export function rawBase(url) {
	const m = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/tree\/([\w./-]+))?\/?$/i.exec(String(url))
	return m ? `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3] ?? 'HEAD'}` : null
}

/** Writes the listings for a downloaded Runtipi store. Files that already say the same are left alone. */
export async function prepareRuntipiStore(dir, url) {
	if (!(await isRuntipiStore(dir))) return false
	const iconBase = rawBase(url)
	const name = /runtipi\/runtipi-appstore/i.test(url) ? 'Runtipi' : `Runtipi: ${String(url).replace(/\.git$/, '').split('/').slice(-2).join('/')}`
	await writeIfChanged(join(dir, 'omarchy-app-store.yml'), YAML.stringify({id: 'runtipi', name}))
	await writeIfChanged(join(dir, MARK), 'Listings here are written by My Own Data Center from apps/.\n')
	const top = new Set(await readdir(dir))
	const made = new Set()
	for (const e of await readdir(join(dir, 'apps'), {withFileTypes: true})) {
		if (!e.isDirectory() || !APP_ID.test(e.name)) continue
		const src = join(dir, 'apps', e.name)
		let config
		let compose
		try {
			config = JSON.parse(await readFile(join(src, 'config.json'), 'utf8'))
			compose = await readFile(join(src, 'docker-compose.yml'), 'utf8')
		} catch {
			continue
		}
		if (config?.id !== e.name) continue
		const out = convertRuntipiApp(config, compose, {iconBase})
		if (!out) continue
		const dest = join(dir, e.name)
		// A folder of the repository's own with that name is not replaced.
		if (top.has(e.name) && !(await exists(join(dest, MARK)))) continue
		await mkdir(dest, {recursive: true})
		await writeIfChanged(join(dest, MARK), '')
		await writeIfChanged(join(dest, 'omarchy-app.yml'), YAML.stringify(out.listing))
		await writeIfChanged(join(dest, 'docker-compose.yml'), out.compose)
		if (out.exports) await writeIfChanged(join(dest, 'exports.sh'), out.exports)
		else await rm(join(dest, 'exports.sh'), {force: true})
		made.add(e.name)
	}
	// Apps Runtipi took out since the last download.
	for (const n of top) if (!made.has(n) && (await exists(join(dir, n, MARK)))) await rm(join(dir, n), {recursive: true, force: true})
	return true
}
async function writeIfChanged(path, text) {
	const old = await readFile(path, 'utf8').catch(() => null)
	if (old !== text) await writeFile(path, text)
}
