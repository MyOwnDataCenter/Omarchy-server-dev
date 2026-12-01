import assert from 'node:assert/strict'
import {test} from 'node:test'

import {installLxcConnector, lxcBasePackagesCommand, lxcConnectorAbilities, lxcConnectorAllowList, lxcUserBusCommand} from '../omarchyd/lxc-install.mjs'
import {guestConnectorPrep} from '../omarchyd/guest-install.mjs'
import {createContainers} from '../omarchyd/containers.mjs'
import {RpcError} from '../omarchyd/rpc.mjs'

test('lxc abilities omit desktop, storage, and vms', () => {
	const abilities = lxcConnectorAbilities()
	assert.equal(abilities.terminal, true)
	assert.equal(abilities.files, true)
	assert.equal(abilities.backup, true)
	assert.equal(abilities.manage, true)
	assert.equal(abilities.services, true)
	assert.equal(abilities.desktop, undefined)
	assert.equal(lxcConnectorAllowList(abilities), 'terminal,files,manage,backup,services')
	assert.equal(lxcConnectorAllowList({...abilities, desktop: true, storage: true, vms: true}), 'terminal,files,manage,backup,services')
})

test('lxc install pairs with containerOf and runs exec', async () => {
	const calls = []
	const pair = async (input) => {
		calls.push(['pair', input])
		return {token: 't', ca: 'a'.repeat(64), source: 'https://example.test', port: 7780, addresses: [{address: '10.0.0.1'}]}
	}
	const run = async (args, opts = {}) => {
		calls.push(['incus', args, opts.input ? 'with-input' : ''])
		return ''
	}
	await installLxcConnector({
		name: 'web',
		username: 'joseph',
		osId: 'debian',
		run,
		pair,
		listAgents: async () => [{containerOf: 'web'}],
		caCertificate: async () => '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----',
		sleep: async () => {},
		enrollTimeoutMs: 100,
	})
	assert.equal(calls[0][0], 'pair')
	assert.equal(calls[0][1].containerOf, 'web')
	assert.equal(calls[0][1].desktop, undefined)
	assert.equal(calls[0][1].storage, undefined)
	assert.equal(calls[0][1].vms, undefined)
	assert.equal(calls[0][1].terminal, true)
	assert.equal(calls[0][1].files, true)
	assert.ok(calls.some((c) => c[0] === 'incus'))
})

test('lxc install retries prep while the container is still booting', async () => {
	let linger = 0
	const paths = []
	const run = async (args) => {
		paths.push(args[3])
		if (args[3] === 'loginctl') {
			linger += 1
			if (linger === 1) throw Object.assign(new Error('Failed to connect to bus'), {code: 1})
		}
		return ''
	}
	const out = await installLxcConnector({
		name: 'web',
		username: 'joseph',
		osId: 'debian',
		run,
		pair: async () => ({token: 't', ca: 'a'.repeat(64), source: 'https://example.test', port: 7780, addresses: [{address: '10.0.0.1'}]}),
		listAgents: async () => [{containerOf: 'web'}],
		caCertificate: async () => '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----',
		sleep: async () => {},
		enrollTimeoutMs: 100,
	})
	assert.equal(out.status, 'ok')
	assert.equal(linger, 2)
	assert.ok(paths.includes('runuser'))
})

test('an Alpine container is prepared with sh and apk before any bash command', async () => {
	const paths = []
	const scripts = []
	const run = async (args) => {
		paths.push(args[3])
		const script = args.slice(4).join(' ')
		scripts.push(script)
		if (args[3] === 'bash' && !scripts.some((line) => line.includes('apk add'))) throw Object.assign(new Error('bash is not installed yet'), {code: 1})
		return ''
	}
	const out = await installLxcConnector({
		name: 'web',
		username: 'joseph',
		osId: 'alpine',
		run,
		pair: async () => ({token: 't', ca: 'a'.repeat(64), source: 'https://example.test', port: 7780, addresses: [{address: '10.0.0.1'}]}),
		listAgents: async () => [{containerOf: 'web'}],
		caCertificate: async () => '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----',
		sleep: async () => {},
		enrollTimeoutMs: 100,
	})
	assert.equal(out.status, 'ok')
	assert.equal(paths[0], '/bin/sh')
	assert.match(scripts[0], /adduser/)
	assert.match(scripts[0], /joseph/)
	const apkAt = scripts.findIndex((line) => /apk add/.test(line) && /bash/.test(line) && /python3/.test(line) && /curl/.test(line) && /runuser/.test(line))
	const bashAt = paths.findIndex((path) => path === 'bash')
	assert.ok(apkAt >= 0 && bashAt > apkAt)
})

test('a NixOS container installs Python from the root channel before enroll', async () => {
	assert.deepEqual(guestConnectorPrep({username: 'joseph', osId: 'nixos'}), [{path: 'loginctl', args: ['enable-linger', 'joseph']}])
	const calls = []
	const run = async (args, opts = {}) => {
		calls.push({text: args.slice(3).join('\n'), timeout: opts.timeout})
		return ''
	}
	const out = await installLxcConnector({
		name: 'web',
		username: 'joseph',
		osId: 'nixos',
		run,
		pair: async () => ({token: 't', ca: 'a'.repeat(64), source: 'https://example.test', port: 7780, addresses: [{address: '10.0.0.1'}]}),
		listAgents: async () => [{containerOf: 'web'}],
		caCertificate: async () => '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----',
		sleep: async () => {},
		enrollTimeoutMs: 100,
	})
	assert.equal(out.status, 'ok')
	const pyAt = calls.findIndex((c) => /nix-env/.test(c.text) && /nixos\.python3/.test(c.text))
	const enrollAt = calls.findIndex((c) => /--user-enroll-only/.test(c.text))
	assert.ok(pyAt >= 0 && enrollAt > pyAt)
	const py = calls[pyAt]
	assert.match(py.text, /\/nix\/var\/nix\/profiles\/per-user\/joseph\/profile/)
	assert.match(py.text, /\/nix\/var\/nix\/profiles\/per-user\/root\/channels\/nixos/)
	const mkdirAt = py.text.indexOf('mkdir -p /nix/var/nix/profiles/per-user/joseph')
	const nixenvAt = py.text.indexOf('nix-env')
	assert.ok(mkdirAt >= 0 && mkdirAt < nixenvAt)
	const confAt = py.text.indexOf('99-modc-path.conf')
	const restartAt = py.text.indexOf('systemctl restart')
	assert.ok(confAt > nixenvAt && restartAt > confAt)
	assert.match(py.text, /PATH=\$home\/\.nix-profile\/bin:\/run\/current-system\/sw\/bin:\/usr\/bin:\/bin/)
	assert.equal(/runuser\s+-u\s+\S+\s+--[^\n]*nix-env/.test(py.text), false)
	assert.ok(py.timeout >= 10 * 60_000)
	assert.equal(calls.some((c) => /apt-get install/.test(c.text)), false)
	const busAt = calls.findIndex((c) => /systemctl start "user@\$\{uid\}\.service"/.test(c.text))
	assert.ok(busAt >= 0 && enrollAt > busAt)
})

test('a template install prepares that system’s packages and opens the user session before enroll', async () => {
	const packages = lxcBasePackagesCommand().args.at(-1)
	assert.match(packages, /apt-get install -y python3 curl ca-certificates/)
	assert.match(packages, /dnf install -y python3 curl ca-certificates/)
	assert.match(packages, /pacman -Sy --needed --noconfirm python curl ca-certificates/)
	assert.match(packages, /zypper --non-interactive install python3 curl ca-certificates/)
	assert.match(packages, /apk add --no-cache bash python3 curl runuser ca-certificates/)
	assert.match(packages, /xbps-install -Sy python3 curl ca-certificates bash/)
	assert.match(lxcUserBusCommand('joseph').args.at(-1), /systemctl start "user@\$\{uid\}\.service"/)
	const steps = []
	const run = async (args) => {
		steps.push(`${args[3]}\n${args.slice(4).join('\n')}`)
		return ''
	}
	const out = await installLxcConnector({
		name: 'web',
		username: 'joseph',
		osId: 'archlinux',
		run,
		pair: async () => ({token: 't', ca: 'a'.repeat(64), source: 'https://example.test', port: 7780, addresses: [{address: '10.0.0.1'}]}),
		listAgents: async () => [{containerOf: 'web'}],
		caCertificate: async () => '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----',
		sleep: async () => {},
		enrollTimeoutMs: 100,
	})
	assert.equal(out.status, 'ok')
	const pkgAt = steps.findIndex((line) => /pacman -Sy --needed --noconfirm python curl ca-certificates/.test(line))
	const lingerAt = steps.findIndex((line) => line.startsWith('loginctl'))
	const busAt = steps.findIndex((line) => /systemctl start "user@\$\{uid\}\.service"/.test(line))
	const enrollAt = steps.findIndex((line) => /--user-enroll-only/.test(line))
	assert.ok(pkgAt >= 0 && lingerAt > pkgAt && busAt > lingerAt && enrollAt > busAt)
})

test('Update connector is offered for an online connector, including one that is current', async () => {
	const {readFile} = await import('node:fs/promises')
	const ui = await readFile(new URL('../web/src/swarm/Swarm.tsx', import.meta.url), 'utf8')
	const at = ui.indexOf('label="Update connector"')
	assert.ok(at > 0)
	const before = ui.slice(Math.max(0, at - 500), at)
	assert.equal(before.includes('updateAvailable'), false)
	assert.match(ui, /connectorUpdate\?\.summary/)
})

test('the container page offers Install connector for the owner', async () => {
	const {readFile} = await import('node:fs/promises')
	const ui = [
		await readFile(new URL('../web/src/containers/CreateContainerSheet.tsx', import.meta.url), 'utf8'),
		await readFile(new URL('../web/src/containers/ContainerDetail.tsx', import.meta.url), 'utf8'),
	].join('\n')
	assert.match(ui, /containers\.installConnector/)
	assert.match(ui, /mutate<\{status: string; message\?: string\}>\('containers\.installConnector', \{name: c\.name, \.\.\.hostInput, username\}\)/)
	assert.match(ui, /Install connector/)
	assert.match(ui, /const \[installConnector, setInstallConnector\] = useState\(true\)/)
	assert.match(ui, /canInstallConnector && installConnector/)
	assert.match(ui, /linuxConnectorOs\(image\.os\)/)
	assert.match(ui, /connectorUsername/)
	assert.match(ui, /Account inside the container/)
	assert.match(ui, /<SwitchRow[\s\S]*label="Install connector"/)
	assert.match(ui, /containerAgent/)
	assert.match(ui, /linuxConnectorOs/)
	assert.match(ui, /<ConnectorControls/)
})

test('containers.installConnector requires a running container and a username', async () => {
	const rows = [{name: 'web', type: 'container', status: 'Stopped', config: {'image.os': 'Debian'}, devices: {}, expanded_devices: {}, state: {}}]
	const run = async (args) => {
		if (args[0] === 'list') return JSON.stringify(rows)
		if (args[0] === 'query') return JSON.stringify({environment: {server_version: '6.8', project: 'user-1000'}})
		return ''
	}
	const pairCalls = []
	const ct = createContainers({
		run,
		connector: {
			pair: async (input) => {
				pairCalls.push(input)
				return {token: 't', ca: 'a'.repeat(64), source: 'https://example.test', port: 7780, addresses: [{address: '10.0.0.1'}]}
			},
			list: async () => [],
			caCertificate: async () => '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----',
		},
	})
	await assert.rejects(() => ct.procedures['containers.installConnector'].run({name: 'web'}), (e) => e instanceof RpcError && e.code === 'PRECONDITION_FAILED')
	rows[0].status = 'Running'
	await assert.rejects(() => ct.procedures['containers.installConnector'].run({name: 'web'}), (e) => e instanceof RpcError && /account|username/i.test(e.message))
	assert.deepEqual(pairCalls, [])
})

test('installConnector on another computer runs inside that container', async () => {
	const host = 'a97bfffb5c03'
	const calls = []
	let execs = 0
	const local = []
	const run = async (args) => {
		local.push(args)
		if (args[0] === 'list') return '[]'
		if (args[0] === 'query') return JSON.stringify({environment: {server_version: '6.8', project: 'user-1000'}})
		return ''
	}
	const ct = createContainers({
		run,
		connectorEnrollTimeoutMs: 400,
		connector: {
			pair: async (input) => {
				calls.push({action: 'pair', input})
				return {token: 't', ca: 'a'.repeat(64), source: 'https://example.test', port: 7780, addresses: [{address: '10.0.0.1'}]}
			},
			list: async () => {
				const agents = [{id: host, name: 'jules', online: true, allowed: {containers: true}, on: {containers: true}}]
				if (execs > 0) agents.push({id: 'bbbbbbbbbbbb', containerOf: 'debian-forky-1', online: true})
				return agents
			},
			call: async (id, action, args) => {
				calls.push({id, action, args})
				if (action === 'lxc-list') return [{name: 'debian-forky-1', type: 'container', status: 'Running', config: {'image.os': 'Debian'}}]
				if (action === 'lxc-guest-exec') {
					execs += 1
					assert.equal(args.command, undefined)
					assert.equal(typeof args.path, 'string')
					return {ok: true}
				}
				throw new Error(`unexpected ${action}`)
			},
			caCertificate: async () => '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----',
		},
	})
	const out = await ct.procedures['containers.installConnector'].run({name: 'debian-forky-1', hostId: host, username: 'joseph'})
	assert.equal(out.status, 'started')
	const end = Date.now() + 3_000
	let guest = []
	while (Date.now() < end) {
		guest = calls.filter((c) => c.action === 'lxc-guest-exec')
		if (guest.some((c) => c.args?.path === 'runuser')) break
		await new Promise((r) => setTimeout(r, 20))
	}
	assert.equal(guest[0].id, host)
	assert.equal(guest[0].args.name, 'debian-forky-1')
	assert.equal(guest[0].args.path, '/bin/sh')
	assert.match(guest[0].args.args.join(' '), /useradd|id /)
	assert.equal(guest.some((c) => c.args.path === 'loginctl'), true)
	assert.equal(guest.some((c) => c.args.path === 'runuser'), true)
	assert.equal(local.some((args) => args[0] === 'exec' || args[0] === 'console'), false)
	assert.equal(calls.some((c) => c.action === 'pair' && c.input.containerOf === 'debian-forky-1'), true)
	const rows = await ct.procedures['containers.list'].run()
	const row = rows.find((c) => c.name === 'debian-forky-1')
	assert.equal(row?.error ?? null, null)
})
