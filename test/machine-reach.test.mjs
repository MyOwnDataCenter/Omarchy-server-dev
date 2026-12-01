// The shared network section is one add form. The live pages render it. The engine calls stay with the caller.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'

const section = readFileSync(new URL('../web/src/machines/page/NetworkSection.tsx', import.meta.url), 'utf8')

test('the network section has the add fields and does not import an engine client', () => {
	assert.match(section, /server port/)
	assert.match(section, /inside port/)
	assert.match(section, /Open/)
	assert.equal(section.includes('containers/'), false)
	assert.equal(section.includes('machines/api'), false)
})

test('the live virtual-machine page and the container page render NetworkSection', () => {
	const vm = readFileSync(new URL('../web/src/machines/page/VmMachinePage.tsx', import.meta.url), 'utf8')
	const container = readFileSync(new URL('../web/src/containers/ContainerDetail.tsx', import.meta.url), 'utf8')
	assert.match(vm, /<NetworkSection/)
	assert.match(container, /<NetworkSection/)
	assert.equal(vm.includes('<PortForwarding'), false)
	assert.match(vm, /machines\.updateSettings/)
	assert.match(vm, /portForwards/)
	assert.match(container, /containers\.addPort/)
	assert.match(container, /containers\.removePort/)
})

test('a joined computer does not gain a Network tab from remembered MAC addresses', () => {
	const computer = readFileSync(new URL('../web/src/swarm/Swarm.tsx', import.meta.url), 'utf8')
	const pageAt = computer.indexOf('export function ComputerMachinePage')
	const page = computer.slice(pageAt, computer.indexOf('export function AgentPlugins'))
	assert.equal(page.includes('NetworkSection'), false)
	assert.match(page, /network: false/)
	assert.equal(page.includes('computerAddresses'), false)
	assert.equal(page.includes('a.macs'), false)
	assert.equal(page.includes('info?.macs'), false)
	assert.equal(page.includes('listeningPorts'), false)
})
