import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {test} from 'node:test'

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8')

test('storage and backups stay in the machine tab', async () => {
	const storage = await read('../web/src/screens/Storage.tsx')
	assert.match(storage, /export function StoragePanel/)
	assert.match(storage, /<MachineShell bare=\{bare\} label=\{label\} onClose=\{onClose\}>/)
	assert.match(storage, /<StoragePage onBack=\{onClose\}/)
	assert.match(storage, /\{onBack && \(/)

	const server = await read('../web/src/fleet/ServerSheet.tsx')
	assert.match(server, /<HostExtraDisks \/>/)
	assert.match(server, /<StoragePage target="host" \/>/)
	assert.match(server, /<BackupsPage \/>/)
	assert.doesNotMatch(server, /place\('storage'/)
	assert.doesNotMatch(server, /place\('backups'/)
	assert.doesNotMatch(server, /phone\?\.pop\(\)/)
	assert.doesNotMatch(server, /if \(more === 'storage'\) return/)

	const guest = await read('../web/src/fleet/GuestLive.tsx')
	assert.match(guest, /<StoragePage target=\{\{agentId: agent\.id, name: machine\.name\}\}/)
	assert.match(guest, /<ComputerBackups id=\{agent\.id\} name=\{machine\.name\}/)
	assert.match(guest, /chrome="bare"/)
	assert.doesNotMatch(guest, /place\(/)
	assert.doesNotMatch(guest, /phone\?\.pop\(\)/)
	assert.doesNotMatch(guest, /onOpenStorage/)
	assert.doesNotMatch(guest, /if \(folderBackups && agent\) return/)

	const machines = await read('../web/src/machines/page/VmMachinePage.tsx')
	assert.match(machines, /shown === 'storage' && sections\.storage/)
	assert.match(machines, /folderBackups=\{sections\.folderBackups\}/)
	assert.doesNotMatch(machines, /place\('storage'/)
	assert.doesNotMatch(machines, /sections\.folderScreen/)
	assert.doesNotMatch(machines, /return <StoragePanel/)
	assert.doesNotMatch(machines, /return <StoragePage/)

	const swarm = await read('../web/src/swarm/Swarm.tsx')
	assert.match(swarm, /<StoragePage target=\{\{agentId: a\.id, name: a\.name\}\}/)
	assert.match(swarm, /<ComputerBackups id=\{a\.id\} name=\{a\.name\}/)
	assert.match(swarm, /chrome="bare"/)
	assert.match(swarm, /place\('services'/)
	assert.doesNotMatch(swarm, /place\('storage'/)
	assert.doesNotMatch(swarm, /place\('backups'/)
	assert.doesNotMatch(swarm, /onClose=\{\(\) => undefined\}/)

	const containers = await read('../web/src/containers/ContainerDetail.tsx')
	assert.match(containers, /<ComputerBackups id=\{agent\.id\} name=\{c\.name\}/)
	assert.match(containers, /chrome="bare"/)
	assert.doesNotMatch(containers, /place\('backups'/)
	assert.doesNotMatch(containers, /phone\?\.pop\(\)/)

	const open = await read('../web/src/screens/Machines.tsx')
	const feature = open.slice(open.indexOf('const openFeature'), open.indexOf('const openGuestConsole'))
	assert.match(feature, /id !== 'services'/)
	assert.match(feature, /desk\.open\('section'/)
	assert.doesNotMatch(feature, /storage/)
	assert.doesNotMatch(feature, /backups/)

	const window = await read('../web/src/screens/MachineWindow.tsx')
	const windowFeature = window.slice(window.indexOf('const openFeature'), window.indexOf('const page'))
	assert.match(windowFeature, /feature !== 'services'/)
	assert.doesNotMatch(windowFeature, /storage/)
	assert.doesNotMatch(windowFeature, /backups/)

	const backups = await read('../web/src/backups.tsx')
	assert.match(backups, /\{onBack && \(/)
})
