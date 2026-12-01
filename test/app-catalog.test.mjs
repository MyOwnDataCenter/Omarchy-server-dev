import assert from 'node:assert/strict'
import {test} from 'node:test'
import YAML from 'yaml'

import {SUBMITTER, adaptCompose, categoryFor, composeChoices, isListed, pickPort, planCatalog, webServiceOf} from '../tools/app-catalog/catalog.mjs'

test('the compose file a project means for running it: the plain one near the top, not dev, CI or cloud variants', () => {
	assert.deepEqual(composeChoices(['docker-compose.dev-azure.yml', 'docker-compose.build.yml', 'docker-compose.yml', 'docker-compose.dev.yml', 'src/x.ts']), ['docker-compose.yml', 'docker-compose.build.yml', 'docker-compose.dev-azure.yml', 'docker-compose.dev.yml'])
	assert.equal(composeChoices(['docker-compose.yml', 'docker-compose.prebuilt.yml'])[0], 'docker-compose.prebuilt.yml')
	assert.equal(composeChoices(['docker/compose.yaml', 'tests/docker-compose.yml'])[0], 'docker/compose.yaml')
	assert.deepEqual(composeChoices(['a/b/c/docker-compose.yml', '.github/compose.yml']), [])
})

test('settings come from the project’s example file; secrets are made per server; the sign-in password is the app’s shown password', () => {
	const files = {'.env.example': 'SECRET_KEY=change_me_in_production\nAUTH_USERNAME=admin\nAUTH_PASSWORD=changeme\nSCAN_RANGE=192.168.1.0/24\nAPI_TOKEN=\n'}
	const out = adaptCompose(
		`services:
  backend:
    image: ghcr.io/pouzor/homelable-backend:3
    env_file: [.env]
    cap_add: [NET_RAW]
    environment:
      SQLITE_PATH: /app/data/homelab.db
      NEXTAUTH_SECRET: \${NEXTAUTH_SECRET:-mysecret}
    volumes: ["backend_data:/app/data", "/etc/localtime:/etc/localtime:ro"]
  frontend:
    image: ghcr.io/pouzor/homelable-frontend:3
    ports: ["3000:80"]
volumes:
  backend_data:
`,
		{read: (p) => files[p] ?? null},
	)
	assert.equal(out.reason, undefined)
	const doc = YAML.parse(out.text)
	const env = doc.services.backend.environment
	assert.equal(env.SECRET_KEY, '${SECRET_KEY}')
	assert.equal(env.AUTH_USERNAME, 'admin')
	assert.equal(env.AUTH_PASSWORD, '${AUTH_PASSWORD}')
	assert.equal(env.SCAN_RANGE, '192.168.1.0/24')
	assert.equal(env.API_TOKEN, '${API_TOKEN}')
	assert.equal(env.NEXTAUTH_SECRET, '${NEXTAUTH_SECRET}', 'a weak default in the file is replaced')
	assert.equal(doc.services.backend.env_file, undefined)
	assert.deepEqual(doc.services.backend.volumes, ['${APP_DATA_DIR}/data/backend_data:/app/data'])
	assert.equal(doc.volumes, undefined)
	assert.match(out.exports, /export AUTH_PASSWORD="\$APP_PASSWORD"/)
	assert.match(out.exports, /derive_entropy "app-\$\{APP_ID\}-SECRET_KEY"/)
	assert.match(out.exports, /derive_entropy "app-\$\{APP_ID\}-NEXTAUTH_SECRET"/)
	assert.deepEqual(out.login, {username: 'admin'})
	assert.deepEqual(out.access, ['backend uses the NET_RAW permission, as its project’s own compose file does'])
})

test('what an app found automatically may not have: the engine, server folders, host network, privileged, unknown settings', () => {
	const no = (yml, re, files = {}) => assert.match(adaptCompose(yml, {read: (p) => files[p] ?? null}).reason, re)
	no('services:\n  a:\n    build: .\n', /built from source/)
	no('services:\n  a:\n    image: x:1\n    volumes: ["/var/run/docker.sock:/var/run/docker.sock"]\n', /container engine/)
	no('services:\n  a:\n    image: x:1\n    volumes: ["/srv/media:/media"]\n', /folder on the server/)
	no('services:\n  a:\n    image: x:1\n    network_mode: host\n', /network/)
	no('services:\n  a:\n    image: x:1\n    privileged: true\n', /privileged/)
	no('services:\n  a:\n    image: x:1\n    env_file: .env\n', /no example/)
	no('services:\n  a:\n    image: x:1\n    environment:\n      URL: ${PUBLIC_URL}\n', /PUBLIC_URL/)
	no('services:\n  a:\n    image: x:1\n    environment:\n      URL: ${PUBLIC_URL:?set it}\n', /PUBLIC_URL/)
	// A setting the project's .env example fills in is fine.
	assert.equal(adaptCompose('services:\n  a:\n    image: x:${TAG}\n', {read: (p) => (p === '.env.example' ? 'TAG=2.1\n' : null)}).reason, undefined)
})

test('its web page is the app’s own service, not the database next to it', () => {
	const c = {repo: 'langfuse/langfuse', name: 'Langfuse'}
	assert.deepEqual(webServiceOf('services:\n  clickhouse:\n    image: clickhouse/clickhouse-server:26\n    ports: ["8123:8123"]\n  langfuse-worker:\n    image: langfuse/langfuse-worker:3\n    ports: ["3030:3030"]\n  langfuse-web:\n    image: langfuse/langfuse:3\n    ports: ["3000:3000"]\n', c), {service: 'langfuse-web', port: 3000})
	assert.deepEqual(webServiceOf('services:\n  db:\n    image: postgres:16\n    ports: ["5432:5432"]\n  web:\n    image: someone/thing:1\n    ports: ["443:443", "80:80"]\n', {repo: 'someone/thing', name: 'Thing'}), {service: 'web', port: 80})
	// Only databases and test tools: not a way to run the app.
	assert.equal(webServiceOf('services:\n  db:\n    image: postgres:16\n    ports: ["5432:5432"]\n  k6:\n    image: grafana/k6\n    ports: ["6565:6565"]\n', {repo: 'typesense/typesense', name: 'Typesense'}), null)
	assert.equal(categoryFor(['Photo Galleries']), 'photography')
	assert.equal(categoryFor(['Money, Budgeting & Management']), 'finance')
	assert.equal(pickPort(3000, new Set([3000, 3001])), 3002)
	assert.equal(pickPort(80, new Set()), 10_000)
})

const repoWith = (compose, extra = {}) => ({paths: ['docker-compose.yml', ...Object.keys(extra)], read: (p) => (p === 'docker-compose.yml' ? compose : (extra[p] ?? null)), version: '1.2.3'})

test('one app, one listing: nothing the official store, Runtipi, Modc or this run already has is added again', async () => {
	const known = [
		{url: 'official', apps: [{id: 'jellyfin', name: 'Jellyfin', image: 'jellyfin/jellyfin', port: 8096}, {id: 'actual', name: 'Actual', image: 'actualbudget/actual-server', port: 5006}]},
		{url: 'runtipi', apps: [{id: 'linkding', name: 'Linkding', image: 'sissbruecker/linkding', port: 8001}]},
		{url: 'modc', apps: [{id: 'notes', name: 'Notes', image: 'someone/notes', port: 4310}]},
	]
	const repos = {
		'jellyfin/jellyfin': repoWith('services:\n  jellyfin:\n    image: jellyfin/jellyfin:10\n    ports: ["8096:8096"]\n'),
		'actualbudget/actual-budget': repoWith('services:\n  actual_server:\n    image: actualbudget/actual-server:25\n    ports: ["5006:5006"]\n'),
		'sissbruecker/linkding': repoWith('services:\n  linkding:\n    image: sissbruecker/linkding:1\n    ports: ["9090:9090"]\n'),
		'pouzor/homelable': repoWith('services:\n  frontend:\n    image: ghcr.io/pouzor/homelable-frontend:3\n    ports: ["3000:80"]\n'),
		'fork/homelable': repoWith('services:\n  frontend:\n    image: ghcr.io/pouzor/homelable-frontend:3\n    ports: ["3000:80"]\n'),
		'chrisvel/tududi': repoWith('services:\n  tududi:\n    image: chrisvel/tududi:latest\n    ports: ["4310:3002"]\n'),
	}
	const fetched = []
	const fetchRepo = async (repo) => (fetched.push(repo), repos[repo] ?? null)
	const pin = async (image) => `${image.replace(/:latest$/, '')}${image.includes(':') ? '' : ':latest'}@sha256:${'a'.repeat(64)}`
	const candidates = [
		{repo: 'jellyfin/jellyfin', name: 'Jellyfin', description: 'Media.', website: 'https://jellyfin.org', tags: ['Media Streaming'], stars: 40000, icon: null},
		{repo: 'actualbudget/actual-budget', name: 'Actual Budget', description: 'Budgets.', website: 'https://actualbudget.org', tags: [], stars: 20000, icon: null},
		{repo: 'sissbruecker/linkding', name: 'linkding', description: 'Bookmarks.', website: 'https://linkding.link', tags: [], stars: 7000, icon: null},
		{repo: 'pouzor/homelable', name: 'Homelable', description: 'Draw your homelab. And more.', website: 'https://github.com/pouzor/homelable', tags: ['Network Utilities'], stars: 1500, icon: null},
		{repo: 'fork/homelable', name: 'Homelable', description: 'A fork.', website: 'https://github.com/fork/homelable', tags: [], stars: 10, icon: null},
		{repo: 'chrisvel/tududi', name: 'tududi', description: 'Tasks.', website: 'https://tududi.com', tags: ['Task Management'], stars: 3000, icon: null},
	]
	const {added, rejected} = await planCatalog({candidates, known, fetchRepo, pin, now: Date.UTC(2026, 11, 1)})
	assert.deepEqual(added.map((a) => a.id), ['tududi', 'homelable'], 'most stars first')
	assert.deepEqual(fetched.includes('jellyfin/jellyfin'), false, 'a name already listed is not even downloaded')
	assert.deepEqual(rejected.map((r) => [r.repo, r.reason]), [
		['jellyfin/jellyfin', 'already listed'],
		['actualbudget/actual-budget', 'already listed'], // same image, names agree
		['sissbruecker/linkding', 'already listed'], // in Runtipi
		['fork/homelable', 'already listed'], // in this run
	])
	const homelable = added[1].listing
	assert.equal(homelable.submitter, SUBMITTER)
	assert.equal(homelable.port, 3000)
	assert.equal(homelable.tagline, 'Draw your homelab')
	assert.equal(homelable.category, 'networking')
	assert.equal(homelable.icon, 'https://github.com/pouzor.png?size=256')
	assert.equal(homelable.addedAt, '2026-12-01T00:00:00.000Z')
	assert.equal(added[0].listing.port, 4311, 'Modc’s Notes has 4310')
	assert.match(YAML.parse(added[0].compose).services.tududi.image, /^chrisvel\/tududi@sha256:a{64}$/)
	// Every listing the run writes is unique against everything, as the App Store will check.
	for (const a of added) assert.equal(isListed(known, {id: a.id, name: a.listing.name, image: a.entry.image}), false)
})

test('a listing the catalog added keeps its id, port and date when it’s refreshed, and gets the new image', async () => {
	const owned = [{id: 'homelable', name: 'Homelable', port: 3555, auto: true, listing: {repo: 'https://github.com/pouzor/homelable', addedAt: '2026-11-20T00:00:00.000Z', submitter: SUBMITTER}}]
	const fetchRepo = async () => repoWith('services:\n  frontend:\n    image: ghcr.io/pouzor/homelable-frontend:3\n    ports: ["3000:80"]\n')
	const {added} = await planCatalog({
		candidates: [{repo: 'pouzor/homelable', name: 'Homelable', description: 'Draw your homelab.', website: 'https://x', tags: [], stars: 1600, icon: null}],
		known: [{url: 'official', apps: []}],
		owned,
		fetchRepo,
		pin: async (i) => `${i}@sha256:${'b'.repeat(64)}`,
	})
	assert.equal(added.length, 1)
	assert.equal(added[0].updated, true)
	assert.equal(added[0].listing.port, 3555)
	assert.equal(added[0].listing.addedAt, '2026-11-20T00:00:00.000Z')
	assert.match(added[0].compose, /homelable-frontend:3@sha256:b{64}/)
})
