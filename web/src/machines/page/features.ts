// One feature map for this server, a joined computer, a virtual machine, and a system container.
// Icons are copied from the control that already represents that feature. Where a container uses a different
// glyph, the physical page (ServerSheet / GuestLive) wins:
// Backups stays `save` (the section), not the container's `download` or the inner row's `history`.
// Config has no icon of its own; `file-text` is the configuration.nix document.
// Hibernate's button is `download`. Suspend's button is `power`, the same glyph as Shut down.
// Start and Resume share `play`, matching the single button on the machine and container pages.

export const FEATURE_ORDER = ['summary', 'files', 'apps', 'storage', 'network', 'devices', 'clips', 'snapshots', 'backups', 'config', 'options', 'hardware', 'cloudinit', 'monitor', 'history', 'manage'] as const

export type FeatureId = (typeof FEATURE_ORDER)[number]

export type MachineKind = 'server' | 'computer' | 'vm' | 'container'

export type FeatureSpec = {id: FeatureId; label: string; icon: string; color: string}

export type MachineCaps = {
	files: boolean
	apps: boolean
	storage: boolean
	network: boolean
	devices: boolean
	clips: boolean
	snapshots: boolean
	backups: boolean
	config: boolean
	manage: boolean
	hardware: boolean
	cloudinit: boolean
	monitor: boolean
	history: boolean
}

export type MachinePowerState = 'running' | 'stopped' | 'paused' | 'hibernated' | 'busy'

export type PowerActionId = 'start' | 'resume' | 'shutdown' | 'restart' | 'pause' | 'stop' | 'suspend' | 'hibernate'

type PowerSpec = {label: string; icon: string; color: string}

function feature(id: FeatureId, label: string, icon: string, color: string): FeatureSpec {
	return {id, label, icon, color}
}

export const FEATURES: Record<FeatureId, FeatureSpec> = {
	summary: feature('summary', 'Summary', 'activity', 'var(--accent)'),
	files: feature('files', 'Files', 'folder', 'var(--blue)'),
	apps: feature('apps', 'Apps', 'store', 'var(--accent)'),
	storage: feature('storage', 'Storage', 'disk', 'var(--teal)'),
	network: feature('network', 'Network', 'networking', 'var(--blue)'),
	devices: feature('devices', 'Devices', 'usb', 'var(--peach)'),
	clips: feature('clips', 'Clip book', 'clipboard', 'var(--teal)'),
	snapshots: feature('snapshots', 'Snapshots', 'history', 'var(--yellow)'),
	backups: feature('backups', 'Backups', 'save', 'var(--green)'),
	config: feature('config', 'Config', 'file-text', 'var(--mauve)'),
	options: feature('options', 'Options', 'settings', 'var(--fg)'),
	hardware: feature('hardware', 'Hardware', 'cpu', 'var(--accent)'),
	cloudinit: feature('cloudinit', 'Cloud-Init', 'key', 'var(--accent)'),
	monitor: feature('monitor', 'Monitor', 'logs', 'var(--green)'),
	history: feature('history', 'Task history', 'list', 'var(--blue)'),
	manage: feature('manage', 'Manage', 'settings', 'var(--mauve)'),
}

export const POWER: Record<PowerActionId, PowerSpec> = {
	start: {label: 'Start', icon: 'play', color: 'var(--green)'},
	resume: {label: 'Resume', icon: 'play', color: 'var(--green)'},
	shutdown: {label: 'Shut down', icon: 'power', color: 'var(--red)'},
	restart: {label: 'Restart', icon: 'restart', color: 'var(--blue)'},
	pause: {label: 'Pause', icon: 'pulse', color: 'var(--yellow)'},
	stop: {label: 'Stop', icon: 'stop', color: 'var(--red)'},
	suspend: {label: 'Suspend', icon: 'power', color: 'var(--orange, #f59e0b)'},
	hibernate: {label: 'Hibernate', icon: 'download', color: 'var(--teal)'},
}

// A container cannot do Apps, Storage, or Devices. Devices is USB, so a server or a computer still gets it when that cap is on.
const CONTAINER_BLOCK: ReadonlySet<FeatureId> = new Set(['apps', 'storage', 'devices'])

/** Ids in FEATURE_ORDER. Summary is always on. Options is a virtual machine or a system container. Hardware, Cloud-Init, Monitor, and Task history are virtual-machine caps. */
export function featuresFor(kind: MachineKind, caps: MachineCaps): FeatureId[] {
	return FEATURE_ORDER.filter((id) => {
		if (id === 'summary') return true
		if (id === 'options') return kind === 'vm' || kind === 'container'
		if (id === 'hardware' || id === 'cloudinit' || id === 'monitor' || id === 'history') return kind === 'vm' && caps[id]
		if (kind === 'container' && CONTAINER_BLOCK.has(id)) return false
		return caps[id]
	})
}

/** Power buttons for this kind and state. Busy is empty. Hibernate is only a virtual machine. Manage gates a joined computer. */
export function powerFor(kind: MachineKind, state: MachinePowerState, caps: MachineCaps): PowerActionId[] {
	if (state === 'busy') return []
	if (kind === 'server') return state === 'running' ? ['restart', 'shutdown'] : []
	if (kind === 'computer') return state === 'running' && caps.manage ? ['suspend', 'restart', 'shutdown'] : []
	if (kind === 'vm') {
		if (state === 'running') return ['shutdown', 'restart', 'pause', 'stop', 'hibernate']
		if (state === 'stopped') return ['start']
		if (state === 'paused') return ['resume', 'stop']
		if (state === 'hibernated') return ['resume']
		return []
	}
	if (state === 'running') return ['shutdown', 'restart', 'pause', 'stop']
	if (state === 'stopped') return ['start']
	if (state === 'paused') return ['resume', 'stop']
	return []
}
