// The settings of one machine. Each panel edits in place: tap or click a row to change it.
import {usePins} from '../fleet/PinButton'
import {SERVER_FLEET_ID} from '../fleet/list'
import type {IconName} from '../icons'
import {duration, haptic, useConfirm} from '../ui'
import {useMachineAction} from './api'

export type PanelId = 'summary' | 'hardware' | 'cloudinit' | 'options' | 'network' | 'usb' | 'clips' | 'snapshots' | 'backups' | 'history' | 'monitor'
export const PANELS: {id: PanelId; label: string; icon: IconName}[] = [
	{id: 'summary', label: 'Summary', icon: 'activity'},
	{id: 'hardware', label: 'Hardware', icon: 'cpu'},
	{id: 'cloudinit', label: 'Cloud-Init', icon: 'key'},
	{id: 'options', label: 'Options', icon: 'settings'},
	{id: 'network', label: 'Port forwarding', icon: 'networking'},
	{id: 'usb', label: 'Devices', icon: 'usb'},
	{id: 'clips', label: 'Clip book', icon: 'clipboard'},
	{id: 'snapshots', label: 'Snapshots', icon: 'history'},
	{id: 'backups', label: 'Backup', icon: 'save'},
	{id: 'history', label: 'Task History', icon: 'list'},
	{id: 'monitor', label: 'Monitor', icon: 'logs'},
]

export {Chart, PendingBanner} from './panelKit'
export {BackupsPanel} from './BackupsPanel'
export {CloudInitPanel} from './CloudInitPanel'
export {HardwarePanel} from './HardwarePanel'
export {HistoryPanel, TaskTable} from './HistoryPanel'
export {MonitorPanel} from './MonitorPanel'
export {OptionsPanel} from './OptionsPanel'
export {SnapshotsPanel} from './SnapshotsPanel'
export {SummaryPanel} from './SummaryPanel'

// ---- power and machine actions ----------------------------------------------------------------
// Everything the Proxmox toolbar offers, with the same confirmations everywhere.
export function usePowerActions(d: {id: string; name: string; state: string; protected?: boolean} | null) {
	const action = useMachineAction()
	const confirm = useConfirm()
	const pins = usePins()
	if (!d) return null
	const run = (path: string, done: string, input: Record<string, unknown> = {}) => (haptic(8), action.mutate({path, input: {id: d.id, ...input}, done}))
	const s = d.state
	const on = s === 'running' || s === 'suspended'
	return {
		pending: action.isPending,
		canStart: s === 'stopped' || s === 'hibernated' || s === 'error',
		on,
		paused: s === 'suspended',
		start: () => run('machines.start', `${d.name} is starting`),
		shutdown: async () => {
			if (await confirm({title: `Shut down ${d.name}?`, body: 'The machine is asked to shut down, like pressing its power button.', confirm: 'Shut down', icon: 'power'})) run('machines.stop', `${d.name} is shutting down`)
		},
		stop: async () => {
			if (await confirm({title: `Stop ${d.name}?`, body: 'This cuts power to the machine immediately. Unsaved work inside it is lost.', confirm: 'Stop', danger: true, icon: 'stop'})) run('machines.forceStop', `${d.name} stopped`)
		},
		reboot: async () => {
			if (await confirm({title: `Reboot ${d.name}?`, body: 'The machine is asked to restart. Pending hardware changes are applied.', confirm: 'Reboot', icon: 'restart'})) run('machines.restart', `${d.name} is rebooting`)
		},
		pause: () => run('machines.pause', `${d.name} paused`),
		resume: () => run('machines.resume', `${d.name} resumed`),
		hibernate: async () => {
			if (await confirm({title: `Hibernate ${d.name}?`, body: 'Its memory is saved to disk and it stops. Start continues exactly where it left off.', confirm: 'Hibernate', icon: 'power'})) run('machines.hibernate', `${d.name} hibernated`)
		},
		clone: async () => {
			if (await confirm({title: `Clone ${d.name}?`, body: 'A full copy with its own disks and a new network address. The machine must be shut down.', confirm: 'Clone', icon: 'copy'})) run('machines.clone', 'Cloning…')
		},
		remove: async (after?: () => void) => {
			if (d.protected) {
				await confirm({title: `${d.name} is protected`, body: 'Turn off Protection in its options before deleting it.', confirm: 'OK', icon: 'shield'})
				return
			}
			const ok = await confirm({title: `Delete ${d.name}?`, body: `${d.name}, its disks and its snapshots are permanently deleted. Backups in Home → Backups are kept. This can’t be undone.`, confirm: `Delete ${d.name}`, danger: true, icon: 'trash'})
			if (ok) {
				action.mutate(
					{path: 'machines.uninstall', input: {id: d.id}, done: `${d.name} deleted`},
					{
						onSuccess: () => {
							pins.remove({kind: 'vm', id: d.id, computer: SERVER_FLEET_ID})
							after?.()
						},
					},
				)
			}
		},
	}
}

export {duration}
