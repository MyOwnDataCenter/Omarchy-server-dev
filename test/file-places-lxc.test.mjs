import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {test} from 'node:test'

import {filePlaces, fileStillHosted} from '../web/src/fleet/filePlaces.ts'
import {isContainerAgent, isGuestAgent} from '../web/src/swarm/guestLink.ts'
import {sendTargets} from '../web/src/clips/view.ts'

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8')

test('a connected LXC agent is a container in Files, not an App Store target or a computer', async () => {
	const agent = {
		id: 'aabbccddeeff',
		name: 'web',
		online: true,
		enrolledAt: 1,
		containerOf: 'web',
		allowed: {files: true},
		on: {files: true},
	}
	assert.equal(isContainerAgent(agent), true)
	assert.equal(isGuestAgent(agent), false)

	const {places} = filePlaces([{id: agent.id, name: agent.name, online: true, filesGranted: true}])
	assert.deepEqual(places, [{id: agent.id, name: 'web', path: `::computer/${agent.id}`, kind: 'computer', browsable: true}])

	const gone = sendTargets({
		serverName: 'Den',
		computers: [{id: agent.id, name: agent.name, online: true, containerOf: 'web', allowed: {files: true}, on: {files: true}}],
		machines: [],
		containers: [],
	})
	assert.equal(gone.some((t) => t.id === agent.id), false)
	const running = sendTargets({
		serverName: 'Den',
		computers: [{id: agent.id, name: agent.name, online: true, containerOf: 'web', allowed: {files: true}, on: {files: true}}],
		machines: [],
		containers: [{name: 'web', status: 'running'}],
	})
	assert.ok(running.some((t) => t.id === agent.id && t.name === 'web' && t.files))

	const files = await read('../web/src/screens/Files.tsx')
	assert.match(files, /isFileComputer/)
	assert.match(files, /kind: "container"/)
	const terminals = await read('../web/src/fleet/Terminals.tsx')
	assert.match(terminals, /!isGuestAgent\(a\) && !isContainerAgent\(a\)/)
	const machines = await read('../web/src/screens/Machines.tsx')
	assert.match(machines, /!isGuestAgent\(a\) && !isContainerAgent\(a\)/)
	const swarm = await read('../web/src/swarm/Swarm.tsx')
	assert.match(swarm, /!isGuestAgent\(a\) && !isContainerAgent\(a\)/)
	const store = await read('../web/src/screens/Store.tsx')
	assert.match(store, /!isContainerAgent\(a\)/)
	const ui = [await read('../web/src/containers/ContainerList.tsx'), await read('../web/src/containers/CreateContainerSheet.tsx'), await read('../web/src/containers/ContainerDetail.tsx')].join('\n')
	assert.doesNotMatch(ui, /openStore/)
	assert.doesNotMatch(ui, /id: 'apps'/)
	const connector = await read('../omarchyd/connector.mjs')
	assert.match(connector, /System containers don’t run the App Store/)
	assert.match(files, /fileStillHosted/)
})

test('a favorite from a deleted machine leaves the file list', () => {
	const live = {
		agentsKnown: true,
		agents: [
			{id: 'aabbccddeeff', guestOf: 'abcd1234'},
			{id: '112233445566'},
			{id: 'ffeeddccbbaa', containerOf: 'web'},
		],
		machinesKnown: true,
		machineIds: new Set(['ffff0000']),
		containersKnown: true,
		containerNames: new Set(['db']),
	}
	assert.equal(fileStillHosted('/Home/keep.txt', live), true)
	assert.equal(fileStillHosted('::computer/aabbccddeeff/docs/a.txt', live), false)
	assert.equal(fileStillHosted('::computer/112233445566/docs/b.txt', live), true)
	assert.equal(fileStillHosted('::computer/ffeeddccbbaa/docs/c.txt', live), false)
	assert.equal(fileStillHosted('::computer/ffeeddccbbaa/docs/c.txt', {...live, containerNames: new Set(['web'])}), true)
	assert.equal(fileStillHosted('::computer/aabbccddeeff/docs/a.txt', {...live, machinesKnown: false}), true)
	assert.equal(fileStillHosted('::computer/aabbccddeeff/docs/a.txt', {...live, agentsKnown: false}), true)
})
