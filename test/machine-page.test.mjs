// The shared machine feature map: one order, one icon, and the power buttons each kind can show.
// The page test reads MachinePage.tsx as text, the same way test/backups-ui.test.mjs reads a source file.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'

import {FEATURE_ORDER, FEATURES, POWER, featuresFor, powerFor} from '../web/src/machines/page/features.ts'

const CAP_KEYS = ['files', 'apps', 'storage', 'network', 'devices', 'clips', 'snapshots', 'backups', 'config', 'manage', 'hardware', 'cloudinit', 'monitor', 'history']

const LABELS = ['Summary', 'Files', 'Apps', 'Storage', 'Network', 'Devices', 'Clip book', 'Snapshots', 'Backups', 'Config', 'Options', 'Hardware', 'Cloud-Init', 'Monitor', 'Task history', 'Manage']

const IDS = ['summary', 'files', 'apps', 'storage', 'network', 'devices', 'clips', 'snapshots', 'backups', 'config', 'options', 'hardware', 'cloudinit', 'monitor', 'history', 'manage']

function caps(on) {
	return Object.fromEntries(CAP_KEYS.map((key) => [key, on]))
}

const allCaps = caps(true)
const noneCaps = caps(false)

test('feature order is the sixteen ids, each with the label from the decision list', () => {
	assert.deepEqual([...FEATURE_ORDER], IDS)
	assert.deepEqual(Object.keys(FEATURES), IDS)
	for (let i = 0; i < IDS.length; i++) {
		assert.equal(FEATURES[IDS[i]].id, IDS[i])
		assert.equal(FEATURES[IDS[i]].label, LABELS[i])
		assert.ok(FEATURES[IDS[i]].icon)
		assert.ok(FEATURES[IDS[i]].color)
	}
	assert.equal(FEATURES.summary.icon, 'activity')
	assert.equal(FEATURES.summary.color, 'var(--accent)')
	assert.equal(FEATURES.files.icon, 'folder')
	assert.equal(FEATURES.files.color, 'var(--blue)')
	assert.equal(FEATURES.network.icon, 'networking')
	assert.equal(FEATURES.network.color, 'var(--blue)')
	assert.equal(FEATURES.snapshots.icon, 'history')
	assert.equal(FEATURES.backups.icon, 'save')
	assert.equal(FEATURES.backups.color, 'var(--green)')
	// Options and Manage are both the settings control. Start and Resume share play. Shut down and Suspend share power.
	assert.equal(FEATURES.options.icon, 'settings')
	assert.equal(FEATURES.manage.icon, 'settings')
	assert.equal(POWER.start.icon, 'play')
	assert.equal(POWER.resume.icon, 'play')
	assert.equal(POWER.shutdown.icon, 'power')
	assert.equal(POWER.suspend.icon, 'power')
})

test('power labels match the buttons already on the machine pages', () => {
	assert.equal(POWER.start.label, 'Start')
	assert.equal(POWER.resume.label, 'Resume')
	assert.equal(POWER.shutdown.label, 'Shut down')
	assert.equal(POWER.restart.label, 'Restart')
	assert.equal(POWER.pause.label, 'Pause')
	assert.equal(POWER.stop.label, 'Stop')
	assert.equal(POWER.suspend.label, 'Suspend')
	assert.equal(POWER.hibernate.label, 'Hibernate')
	assert.equal(POWER.restart.icon, 'restart')
	assert.equal(POWER.pause.icon, 'pulse')
	assert.equal(POWER.stop.icon, 'stop')
	assert.equal(POWER.hibernate.icon, 'download')
	for (const action of Object.values(POWER)) {
		assert.ok(action.icon)
		assert.ok(action.color)
	}
})

test('featuresFor keeps FEATURE_ORDER and drops what that kind cannot do', () => {
	const containerAll = ['summary', 'files', 'network', 'clips', 'snapshots', 'backups', 'config', 'options', 'manage']
	assert.deepEqual(featuresFor('container', allCaps), containerAll)
	assert.deepEqual(
		featuresFor('container', {...allCaps, clips: false}),
		containerAll.filter((id) => id !== 'clips'),
	)
	for (const id of ['apps', 'storage', 'devices', 'hardware', 'cloudinit', 'monitor']) {
		assert.equal(featuresFor('container', allCaps).includes(id), false)
	}
	assert.deepEqual(featuresFor('vm', allCaps), [...FEATURE_ORDER])
	assert.deepEqual(featuresFor('vm', noneCaps), ['summary', 'options'])
	const computerAll = FEATURE_ORDER.filter((id) => !['hardware', 'cloudinit', 'monitor', 'history'].includes(id))
	assert.deepEqual(featuresFor('computer', allCaps), [...computerAll])
	assert.deepEqual(featuresFor('server', allCaps), [...computerAll])
	assert.equal(featuresFor('computer', allCaps).includes('devices'), true)
	assert.equal(featuresFor('server', allCaps).includes('devices'), true)
	assert.equal(featuresFor('computer', {...allCaps, devices: false}).includes('devices'), false)
	assert.equal(featuresFor('server', {...allCaps, devices: false}).includes('devices'), false)
	assert.equal(featuresFor('container', {...allCaps, devices: true}).includes('devices'), false)
	assert.deepEqual(featuresFor('computer', noneCaps), ['summary', 'options'])
	assert.deepEqual(featuresFor('server', noneCaps), ['summary', 'options'])
	const partial = {...allCaps, apps: false, storage: false, snapshots: false, backups: false}
	const partialIds = computerAll.filter((id) => !['apps', 'storage', 'snapshots', 'backups'].includes(id))
	assert.deepEqual(featuresFor('computer', partial), [...partialIds])
	assert.deepEqual(featuresFor('server', partial), [...partialIds])
	assert.equal(featuresFor('vm', {...allCaps, hardware: false, cloudinit: false, monitor: false, history: false}).includes('hardware'), false)
	assert.equal(featuresFor('vm', {...allCaps, history: false}).includes('history'), false)
	assert.equal(featuresFor('server', allCaps).includes('hardware'), false)
})

test('powerFor follows the power table and never offers hibernate off a virtual machine', () => {
	assert.deepEqual(powerFor('server', 'running', allCaps), ['restart', 'shutdown'])
	assert.deepEqual(powerFor('server', 'stopped', allCaps), [])
	assert.deepEqual(powerFor('server', 'busy', allCaps), [])
	assert.deepEqual(powerFor('computer', 'running', allCaps), ['suspend', 'restart', 'shutdown'])
	assert.deepEqual(powerFor('computer', 'running', noneCaps), [])
	assert.deepEqual(powerFor('computer', 'stopped', allCaps), [])
	assert.deepEqual(powerFor('vm', 'running', allCaps), ['shutdown', 'restart', 'pause', 'stop', 'hibernate'])
	assert.deepEqual(powerFor('vm', 'stopped', allCaps), ['start'])
	assert.deepEqual(powerFor('vm', 'paused', allCaps), ['resume', 'stop'])
	assert.deepEqual(powerFor('vm', 'hibernated', allCaps), ['resume'])
	assert.deepEqual(powerFor('vm', 'busy', allCaps), [])
	assert.deepEqual(powerFor('container', 'running', allCaps), ['shutdown', 'restart', 'pause', 'stop'])
	assert.deepEqual(powerFor('container', 'stopped', allCaps), ['start'])
	assert.deepEqual(powerFor('container', 'paused', allCaps), ['resume', 'stop'])
	assert.deepEqual(powerFor('container', 'hibernated', allCaps), [])
	assert.deepEqual(powerFor('container', 'busy', allCaps), [])
	for (const kind of ['server', 'computer', 'container']) {
		for (const state of ['running', 'stopped', 'paused', 'hibernated', 'busy']) {
			assert.equal(powerFor(kind, state, allCaps).includes('hibernate'), false)
		}
	}
})

test('the machine page puts feature tabs above the section and takes power labels from the map', () => {
	const src = readFileSync(new URL('../web/src/machines/page/MachinePage.tsx', import.meta.url), 'utf8')
	const css = readFileSync(new URL('../web/src/styles.css', import.meta.url), 'utf8')
	assert.match(src, /export function MachinePage/)
	assert.match(src, /FEATURES\[id\]\.label/)
	assert.match(src, /POWER\[id\]\.label/)
	assert.match(src, /featuresFor\(kind,\s*caps\)/)
	assert.match(src, /powerFor\(kind,\s*powerState,\s*powerCaps \?\? caps\)/)
	assert.match(src, /includes\(section\)/)
	assert.match(src, /onSection\(/)
	assert.match(src, /onPower\(/)
	assert.match(src, /power\.length > 0 &&/)
	const nameAt = src.indexOf('{name}')
	const powerAt = src.indexOf('POWER[id].label')
	const terminalAt = src.indexOf('Terminal')
	const tabsAt = src.indexOf('role="tablist"')
	const childrenAt = src.indexOf('{children}')
	assert.ok(nameAt !== -1 && powerAt > nameAt, 'header is above the power group')
	assert.ok(terminalAt > powerAt, 'the terminal row is below the power group')
	assert.ok(tabsAt > terminalAt, 'the tab strip is below the terminal row')
	assert.ok(childrenAt > tabsAt, 'the tab strip markup is above the section slot')
	const powerRegion = src.slice(powerAt - 500, powerAt)
	assert.match(powerRegion, /flexWrap:\s*'wrap'/)
	const tabRegion = src.slice(src.indexOf('segmented glass'), childrenAt)
	assert.match(tabRegion, /segmented glass/)
	assert.match(tabRegion, /role="tablist"/)
	assert.match(tabRegion, /aria-selected/)
	assert.match(tabRegion, /overflowX:\s*'auto'/)
	assert.match(tabRegion, /gridAutoColumns:\s*'max-content'/)
	assert.match(tabRegion, /whiteSpace:\s*'nowrap'/)
	assert.doesNotMatch(tabRegion, /flexWrap:\s*'wrap'/)
	assert.doesNotMatch(tabRegion, /aria-pressed/)
	assert.equal(src.includes('FilterBar'), false)
	assert.equal(src.includes('Reboot'), false)
	assert.equal(src.includes('Force stop'), false)
	assert.equal(src.includes('Shutdown'), false)
	assert.match(src, /desktop\?:/)
	assert.match(src, /\{desktop && \([\s\S]*?\bDesktop\b/)
	assert.doesNotMatch(src, /aria-pressed/)
	assert.doesNotMatch(src, /var\(--glass-2\)/)
	assert.doesNotMatch(src, /boxShadow/)
	assert.match(css, /\.machine-page \.segmented button\[aria-selected='true'\] \{[^}]*background:\s*var\(--glass-2\)/)
	assert.match(css, /:is\(\[data-theme='latte'\], \[data-theme='linen'\], \[data-theme='sky'\]\) \.machine-page \.segmented button\[aria-selected='true'\] \{\s*background:\s*#fff;\s*\}/)
})

test('phone and desktop open a virtual machine and a container on MachinePage', () => {
	const machines = readFileSync(new URL('../web/src/screens/Machines.tsx', import.meta.url), 'utf8')
	const phone = readFileSync(new URL('../web/src/machines/page/PhoneStack.tsx', import.meta.url), 'utf8')
	const desk = readFileSync(new URL('../web/src/machines/page/DesktopShell.tsx', import.meta.url), 'utf8')
	const containers = readFileSync(new URL('../web/src/containers/ContainerDetail.tsx', import.meta.url), 'utf8')
	assert.match(phone, /aria-label="Back"/)
	assert.match(phone, /onBack\(\)/)
	assert.match(phone, /push\(panel/)
	assert.match(desk, />Window</)
	assert.match(desk, />Flat</)
	assert.match(desk, /mode === 'window'/)
	assert.doesNotMatch(desk, /onSection/)
	const phoneBranch = machines.slice(machines.indexOf("shell === 'phone'"), machines.indexOf("shell === 'desktop'"))
	assert.ok(phoneBranch.includes('<PhoneStack'), 'phone path wraps PhoneStack')
	assert.match(phoneBranch, /<VmMachinePage/)
	assert.match(phoneBranch, /<ContainerDetail[\s\S]*\bpage/)
	const deskBranch = machines.slice(machines.indexOf("shell === 'desktop'"))
	assert.match(deskBranch, /<DesktopShell/)
	assert.match(deskBranch, /<VmMachinePage/)
	assert.match(deskBranch, /<ContainerDetail[\s\S]*\bpage/)
	const open = readFileSync(new URL('../web/src/machines/page/VmMachinePage.tsx', import.meta.url), 'utf8')
	assert.match(open, /export function VmMachinePage[\s\S]*<MachinePage[\s\S]*kind="vm"/)
	assert.match(open, /desktop=\{\{/)
	assert.match(containers, /if \(page\)[\s\S]*<MachinePage[\s\S]*kind="container"/)
	const pageBlock = containers.slice(containers.indexOf('if (page)'), containers.indexOf('if (page)') + 1800)
	assert.doesNotMatch(pageBlock, /desktop=\{\{/)
	const flat = machines.slice(machines.indexOf('showCompact ?'), machines.indexOf(': wide &&'))
	assert.doesNotMatch(flat, /<VmView/)
	assert.match(flat, /<DesktopShell/)
	assert.match(flat, /<VmMachinePage/)
	assert.match(flat, /<ContainerDetail/)
	assert.match(machines, /raw === 'flat'/)
	assert.match(machines, /return 'window'/)
})

test('this server and a joined computer open on the shared machine page', () => {
	const server = readFileSync(new URL('../web/src/fleet/ServerSheet.tsx', import.meta.url), 'utf8')
	assert.doesNotMatch(server, /DetailFrame/)
	assert.match(server, /<MachinePage[\s\S]*kind="server"/)
	const machines = readFileSync(new URL('../web/src/screens/Machines.tsx', import.meta.url), 'utf8')
	const phoneBranch = machines.slice(machines.indexOf("shell === 'phone'"), machines.indexOf("shell === 'desktop'"))
	const deskBranch = machines.slice(machines.indexOf("shell === 'desktop'"))
	assert.match(phoneBranch, /<PhoneStack[\s\S]*<ComputerMachinePage/)
	assert.match(phoneBranch, /<PhoneStack[\s\S]*<ServerSheet/)
	assert.match(deskBranch, /<DesktopShell[\s\S]*<ComputerMachinePage/)
	assert.match(deskBranch, /<DesktopShell[\s\S]*<ServerSheet/)
	const flat = machines.slice(machines.indexOf('showCompact ?'), machines.indexOf(': wide &&'))
	assert.match(flat, /<DesktopShell[\s\S]*<ComputerMachinePage/)
	assert.match(flat, /layout="nav"/)
	const computer = readFileSync(new URL('../web/src/swarm/Swarm.tsx', import.meta.url), 'utf8')
	const pageAt = computer.indexOf('export function ComputerMachinePage')
	const page = computer.slice(pageAt, computer.indexOf('export function AgentPlugins'))
	assert.match(page, /<MachinePage[\s\S]*kind="computer"/)
	assert.doesNotMatch(page, /DetailFrame/)
	assert.doesNotMatch(server, /label: 'Virtual machines'[\s\S]*role="tab"/)
})

test('a container opened from the host list uses the shared page', () => {
	const list = readFileSync(new URL('../web/src/containers/ContainerList.tsx', import.meta.url), 'utf8')
	const detail = readFileSync(new URL('../web/src/containers/ContainerDetail.tsx', import.meta.url), 'utf8')
	const sheetAt = list.indexOf('export function ContainerSheet')
	const sheet = list.slice(sheetAt)
	assert.match(sheet, /<ContainerDetail page/)
	assert.doesNotMatch(sheet, /<Sheet/)
	assert.match(detail, /if \(page\)[\s\S]*<MachinePage[\s\S]*kind="container"/)
	assert.match(detail, /busy \|\| placeholder \|\| c\.job/)
	assert.doesNotMatch(detail, /className="actions mx-power"/)
	assert.match(detail, /list=\{false\}/)
})

test('a joined computer’s Options tab is not the manage body', () => {
	const computer = readFileSync(new URL('../web/src/swarm/Swarm.tsx', import.meta.url), 'utf8')
	const pageAt = computer.indexOf('export function ComputerMachinePage')
	const page = computer.slice(pageAt, computer.indexOf('export function AgentPlugins'))
	assert.doesNotMatch(page, /current === 'options' \|\| current === 'manage'/)
	assert.match(page, /current === 'manage' \?/)
	assert.match(page, /manage: true/)
	assert.match(page, /powerCaps=\{\{\.\.\.caps, manage: may\(a, 'manage'\)\}\}/)
	assert.doesNotMatch(page, /manage: !offline && may\(a, 'manage'\)/)
	assert.doesNotMatch(page, /if \(backups\) return <ComputerBackups/)
	assert.doesNotMatch(page, /if \(services\) return/)
})

test('the phone container page does not add a second back control', () => {
	const machines = readFileSync(new URL('../web/src/screens/Machines.tsx', import.meta.url), 'utf8')
	const detail = readFileSync(new URL('../web/src/containers/ContainerDetail.tsx', import.meta.url), 'utf8')
	const phoneBranch = machines.slice(machines.indexOf("shell === 'phone'"), machines.indexOf("shell === 'desktop'"))
	assert.match(phoneBranch, /<ContainerDetail page headerBack=\{false\}/)
	assert.match(phoneBranch, /onBack=\{\(\) => setContainerId\(null\)\}/)
	assert.match(detail, /onBack=\{headerBack \? onBack : undefined\}/)
	const deskBranch = machines.slice(machines.indexOf("shell === 'desktop'"))
	assert.doesNotMatch(deskBranch, /headerBack=\{false\}/)
})

test('window, flat, and the phone place a drill instead of replacing the page', () => {
	const place = readFileSync(new URL('../web/src/machines/page/sectionPlace.ts', import.meta.url), 'utf8')
	const vm = readFileSync(new URL('../web/src/machines/page/VmMachinePage.tsx', import.meta.url), 'utf8')
	const machines = readFileSync(new URL('../web/src/screens/Machines.tsx', import.meta.url), 'utf8')
	assert.match(place, /phone\.push\(panel\)/)
	assert.match(place, /shell\?\.mode === 'window'/)
	assert.match(place, /shell\.go\(id\)/)
	assert.match(place, /showInline\(\)/)
	assert.doesNotMatch(vm, /if \(storage\) return/)
	assert.match(vm, /\{sections\.lead\}/)
	const leadAt = vm.indexOf('{sections.lead}')
	const summaryAt = vm.indexOf("section === 'summary'")
	assert.ok(leadAt !== -1 && summaryAt > leadAt, 'install connector stays with the page, not only Summary')
	assert.match(vm, /section === 'storage' && \(storage \? <StoragePage/)
	assert.match(machines, /desk\.open\('section'/)
	assert.match(machines, /id === 'storage'/)
	assert.doesNotMatch(machines, /label="Flat"/)
})
