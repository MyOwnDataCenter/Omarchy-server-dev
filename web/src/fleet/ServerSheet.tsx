import {useState} from 'react'
import {useQuery} from '@tanstack/react-query'

import {query, type Machine, type UserApp} from '../api'
import {useAction} from '../data'
import {Icon} from '../icons'
import {PinButton} from './PinButton'
import {ServerRings, useServerGaugeMetrics} from './serverGauges'
import {SheetGroup} from './sheetGroup'
import {themeAction} from '../theme/themeAction'
import {ThemePicker} from '../theme/ThemePicker'
import {Row, haptic, useConfirm, useToast} from '../ui'
import {MachineSeen} from './MachineSeen'
import {openStore} from './openStore'
import {MachineApps} from './MachineApps'
import {SERVER_FLEET_ID} from './list'
import {reachLabel} from './machineManagerLogic'
import {StoragePage, StoragePanel} from '../screens/Storage'
import {useNode} from '../machines/api'
import {BackupsPage} from '../backups'
import {ServerLogs, ServerNetwork} from '../screens/machineHost'
import {ContainersPanel} from '../containers/Containers'
import {ClipBook} from '../clips/ClipBook'
import {serverHere} from '../clips/view'
import {serverPower} from '../power'
import {BackupsSection} from '../machines/page/BackupsSection'
import {FilesSection} from '../machines/page/FilesSection'
import {MachinePage} from '../machines/page/MachinePage'
import {Readings} from '../machines/page/Readings'
import {featuresFor, type FeatureId, type MachineCaps, type PowerActionId} from '../machines/page/features'

export function ServerSheet({
	name,
	owner,
	vms,
	onClose,
	onDesktop,
	onTerminal,
	onOpenVm,
	onCreateVm,
	onOpenApp,
	onBack,
	bare,
	layout = 'page',
}: {
	name: string
	owner: boolean
	vms: Machine[]
	onClose: () => void
	onDesktop: () => void
	onTerminal?: () => void
	onOpenVm: (id: string) => void
	onCreateVm: () => void
	onOpenApp?: (app: UserApp) => void
	onBack?: () => void
	/** Desktop Machines window: the page sits in the split, not over the screen. */
	bare?: boolean
	/** Compact Machines starts on Summary. The phone starts on Files. Both use the same page. */
	layout?: 'page' | 'nav'
}) {
	const node = useNode()
	const {uptime} = useServerGaugeMetrics()
	const themes = useQuery({
		queryKey: ['omarchy.themes'],
		queryFn: () => query<{installed: {slug: string; name: string; current: boolean}[]}>('omarchy.themes'),
		enabled: owner,
	})
	const installed = themes.data?.installed ?? []
	const action = useAction()
	const confirm = useConfirm()
	const toast = useToast()
	const currentTheme = installed.find((t) => t.current)?.name ?? ''
	const [tab, setTab] = useState<FeatureId>(layout === 'nav' ? 'summary' : 'files')
	const [more, setMore] = useState<'storage' | 'backups' | null>(null)
	const [containersOpen, setContainersOpen] = useState(false)
	const [logsOpen, setLogsOpen] = useState(false)
	const online = !node.isError
	const caps: MachineCaps = {
		files: true,
		apps: true,
		storage: owner,
		network: owner,
		devices: false,
		clips: true,
		snapshots: false,
		backups: owner,
		config: false,
		manage: owner,
		hardware: false,
		cloudinit: false,
		monitor: false,
		history: false,
	}
	const visible = featuresFor('server', caps)
	const current = visible.includes(tab) ? tab : 'summary'
	const onPower = (id: PowerActionId) => {
		if (id === 'restart') void serverPower('restart', confirm, toast)
		else if (id === 'shutdown') void serverPower('shutdown', confirm, toast)
	}
	if (more === 'storage') return <StoragePanel bare={bare} target="host" onClose={() => setMore(null)} />
	if (more === 'backups') return <BackupsPage onBack={() => setMore(null)} />
	const n = node.data
	const tabs = [
		{
			id: 'files',
			label: 'Files',
			body: <FilesSection name={name} stopped={false} scope={{kind: 'server'}} windowId="machine:server" />,
		},
		{
			id: 'clips',
			label: 'Clip book',
			body: <ClipBook here={serverHere(name)} readings />,
		},
		{
			id: 'apps',
			label: 'Apps',
			body: <Row icon="store" color="var(--accent)" label="App Store" sub={`Installs on ${name}`} onClick={() => (haptic(6), onClose(), openStore({id: SERVER_FLEET_ID, kind: 'server', name}))} />,
		},
		...(owner
			? [
					{id: 'storage', label: 'Storage', body: <Row icon="disk" color="var(--teal)" label="Storage" sub="Drives, pools, and drive sleep" onClick={() => (haptic(6), setMore('storage'))} />},
					{id: 'backups', label: 'Backups', body: <Row icon="history" color="var(--green)" label="Backups" sub="Apps, settings, and this server’s machines" onClick={() => (haptic(6), setMore('backups'))} />},
				]
			: []),
		{
			id: 'machines',
			label: 'Virtual machines',
			body: (
				<>
					{vms.length === 0 ? <p className="quiet">No virtual machines on {name}.</p> : vms.map((vm) => <Row key={vm.id} icon="machine" label={vm.name} sub="Virtual machine" onClick={() => (haptic(6), onOpenVm(vm.id))} />)}
					<button type="button" className="btn small" style={{margin: '8px 12px 12px'}} onClick={() => (haptic(6), onCreateVm())}>
						<Icon name="plus" size={15} /> Create VM
					</button>
				</>
			),
		},
		...(owner ? [{id: 'containers', label: 'LXC containers', body: <ContainersPanel serverName={name} />}] : []),
		...(owner
			? [
					{id: 'network', label: 'Network', body: <ServerNetwork />},
					{id: 'logs', label: 'Logs', body: <ServerLogs />},
					{
						id: 'manage',
						label: 'Manage',
						body: (
							<Row
								icon="palette"
								color="#a855f7"
								label="Theme"
								trailing={
									<ThemePicker
										themes={installed.map((t) => t.name)}
										theme={currentTheme}
										disabled={action.isPending || !installed.length}
										onPick={(picked) => {
											const slug = installed.find((t) => t.name === picked)?.slug
											if (!slug) return
											const call = themeAction({kind: 'server', slug})
											if ('path' in call) action.mutate({path: call.path, input: call.input, done: `Setting ${picked} on ${name}…`})
										}}
									/>
								}
							/>
						),
					},
				]
			: []),
	]
	const hostOnly = (id: string) => tabs.find((item) => item.id === id)?.body
	const reach = reachLabel('server', online)
	return (
		<MachinePage
			kind="server"
			name={name}
			status={reach}
			caps={caps}
			powerState={online ? 'running' : 'stopped'}
			section={current}
			onSection={setTab}
			onPower={onPower}
			terminal={{enabled: !!onTerminal, onOpen: () => onTerminal?.()}}
			desktop={owner ? {enabled: true, onOpen: onDesktop} : undefined}
			pin={<PinButton pin={{kind: 'machine', id: SERVER_FLEET_ID, computer: ''}} name={name} />}
			onBack={onBack}
		>
			{current === 'summary' ? (
				<>
					{n?.performanceWarning && (
						<div className="error" role="alert">
							<Icon name="alert" size={18} />
							{n.performanceWarning}
						</div>
					)}
					<Readings
						status={reach.label}
						live={
							<>
								<ServerRings name={name} />
								<MachineSeen online={online} uptime={uptime} />
							</>
						}
					/>
					<SheetGroup title="Status">
						<Row icon="cpu" color="var(--accent)" label="CPU" sub={n ? `${n.threads} × ${n.cpuModel}` : '–'} />
						<Row icon="activity" color="var(--accent)" label="Load average" trailing={n ? <b>{n.loadAverage.map((x) => x.toFixed(2)).join(', ')}</b> : undefined} />
						<Row icon="machine" color="#8e8e93" label="Virtualization" sub={n ? `${n.kvmAvailable ? 'KVM' : 'Software only (slow)'} · libvirt ${n.libvirtVersion ?? '?'} · QEMU ${n.qemuVersion ?? '?'}` : '–'} />
						<Row icon="machine" color="var(--accent)" label="Machines" trailing={n ? <b>{`${n.counts.running} of ${n.counts.total} online`}</b> : undefined} />
					</SheetGroup>
					{hostOnly('machines')}
					{(hostOnly('containers') || hostOnly('logs')) && (
						<div className="glass group">
							{hostOnly('containers') && (
								<Row icon="category" label="LXC containers" expanded={containersOpen} onClick={() => (haptic(6), setContainersOpen((open) => !open))} />
							)}
							{hostOnly('logs') && <Row icon="logs" label="Logs" expanded={logsOpen} onClick={() => (haptic(6), setLogsOpen((open) => !open))} />}
						</div>
					)}
					{containersOpen && hostOnly('containers')}
					{logsOpen && hostOnly('logs')}
				</>
			) : current === 'storage' ? (
				<StoragePage target="host" />
			) : current === 'backups' ? (
				<BackupsSection rows={[]} footer="" machineCopies={false} onBackup={() => undefined} onRestore={() => undefined} onDelete={() => undefined} extra={<BackupsPage />} />
			) : current === 'apps' ? (
				<>
					<button type="button" className="btn small" title={`Installs on ${name}`} onClick={() => (haptic(6), onClose(), openStore({id: SERVER_FLEET_ID, kind: 'server', name}))}>
						<Icon name="store" size={14} /> App Store
					</button>
					<MachineApps computerId={SERVER_FLEET_ID} name={name} onOpenApp={onOpenApp} />
				</>
			) : (
				tabs.find((item) => item.id === current)?.body
			)}
		</MachinePage>
	)
}
