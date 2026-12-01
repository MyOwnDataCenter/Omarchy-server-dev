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

test('readings places the address and does not invent a zero for a missing series', () => {
	const readings = readFileSync(new URL('../web/src/machines/page/Readings.tsx', import.meta.url), 'utf8')
	assert.match(readings, /machine-readings-address/)
	assert.match(readings, /\{address\}/)
	assert.equal(readings.includes('0'), false)
	assert.equal(readings.includes('useQuery'), false)
	assert.equal(readings.includes('useStats'), false)
	assert.equal(readings.includes('fetch('), false)
	const container = readFileSync(new URL('../web/src/containers/ContainerDetail.tsx', import.meta.url), 'utf8')
	const summaryAt = container.indexOf("id: 'summary'")
	const summary = container.slice(summaryAt, container.indexOf("id: 'network'"))
	assert.match(summary, /<Readings/)
	assert.match(summary, /live=\{<Graphs/)
	assert.match(summary, /<Resources/)
	assert.equal(summary.includes('charts='), false)
	const resources = container.slice(container.indexOf('function Resources'), container.indexOf('function Backups'))
	assert.match(resources, /label="Address"/)
	assert.match(resources, /label="Change resources"/)
	const vm = readFileSync(new URL('../web/src/machines/SummaryPanel.tsx', import.meta.url), 'utf8')
	assert.match(vm, /<Readings/)
	assert.match(vm, /<dt>Address<\/dt>/)
	assert.match(vm, /title="CPU usage"/)
	assert.match(vm, /title="Memory usage"/)
	assert.match(vm, /title="Network traffic"/)
	assert.match(vm, /title="Disk IO"/)
	const page = readFileSync(new URL('../web/src/machines/page/VmMachinePage.tsx', import.meta.url), 'utf8')
	assert.match(page, /<Readings/)
	assert.match(page, /<SummaryPanel d=\{d\} live=\{/)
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
