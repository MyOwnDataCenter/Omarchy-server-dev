import {useState} from 'react'

import {SERVER_FLEET_ID} from '../fleet/list'
import {Icon} from '../icons'
import {Row, Sheet, StatusPill, haptic} from '../ui'
import {containerPill, osColor, osLabel, useContainerStatus, useContainers, type Container} from './containerModel'
import {ContainerDetail} from './ContainerDetail'
import {CreateContainer, SetUp} from './CreateContainerSheet'

function ContainerRow({c, onOpen}: {c: Container; onOpen: () => void}) {
	const pill = containerPill(c)
	return (
		<Row
			icon="category"
			color={osColor(c.os)}
			label={c.name}
			sub={c.progress || [osLabel(c) || (c.from ? `from ${c.from}` : ''), c.addresses.find((a) => a.family === 'IPv4')?.address, c.tags.join(', ')].filter(Boolean).join(' · ') || 'Container'}
			trailing={<StatusPill {...pill} />}
			onClick={() => (haptic(6), onOpen())}
		/>
	)
}

export function ContainersPanel({serverName}: {serverName: string}) {
	const status = useContainerStatus()
	const ready = status.data?.available === true
	const list = useContainers(ready)
	const [open, setOpen] = useState<string | null>(null)
	const [creating, setCreating] = useState(false)

	if (status.isLoading) return <div className="skeleton" style={{height: 120, borderRadius: 16}} />
	if (status.data && !status.data.available) return <SetUp status={status.data} onCheck={() => status.refetch()} checking={status.isFetching} />
	if (status.isError) return <p className="quiet">{(status.error as Error).message}</p>

	const rows = (list.data ?? []).filter((c) => !c.hostId || c.hostId === SERVER_FLEET_ID)
	const current = open ? rows.find((c) => c.name === open) : null
	if (creating)
		return (
			<CreateContainer
				lockedHost={{id: SERVER_FLEET_ID, name: serverName}}
				onDone={() => setCreating(false)}
				existing={rows.map((c) => c.name)}
				serverName={serverName}
			/>
		)
	return (
		<>
			{list.isLoading ? (
				<div className="skeleton" style={{height: 80, borderRadius: 16}} />
			) : rows.length === 0 ? (
				<p className="quiet">No containers on {serverName}. A container is a lightweight Linux system that shares this server’s kernel: it starts in seconds and uses far less memory than a virtual machine.</p>
			) : (
				rows.map((c) => <ContainerRow key={c.name} c={c} onOpen={() => setOpen(c.name)} />)
			)}
			{open && current && <ContainerSheet c={current} all={rows} onClose={() => setOpen(null)} onOpen={setOpen} />}
			<button type="button" className="btn small" style={{margin: '8px 12px 12px'}} onClick={() => (haptic(6), setCreating(true))}>
				<Icon name="plus" size={15} /> New container
			</button>
		</>
	)
}

/** LXC containers on one joined computer: the same list, page, and creator as this server, locked to that computer. */
export function HostContainers({hostId, hostName, canCreate}: {hostId: string; hostName: string; canCreate: boolean}) {
	const list = useContainers(true)
	const [open, setOpen] = useState<string | null>(null)
	const [creating, setCreating] = useState(false)
	const rows = (list.data ?? []).filter((c) => c.hostId === hostId)
	if (list.isLoading && !list.data) return <div className="skeleton" style={{height: 80, borderRadius: 16}} />
	if (list.isError) return <p className="quiet">{(list.error as Error).message}</p>
	if (creating)
		return (
			<CreateContainer
				lockedHost={{id: hostId, name: hostName}}
				onDone={() => setCreating(false)}
				existing={(list.data ?? []).map((c) => c.name)}
				backLabel={hostName}
				serverName={hostName}
			/>
		)
	const current = open ? (rows.find((c) => c.name === open) ?? null) : null
	return (
		<>
			{rows.length === 0 ? (
				<p className="quiet">No containers on {hostName}.</p>
			) : (
				rows.map((c) => <ContainerRow key={c.name} c={c} onOpen={() => setOpen(c.name)} />)
			)}
			{current && <ContainerSheet c={current} all={list.data ?? rows} onClose={() => setOpen(null)} onOpen={setOpen} />}
			{canCreate && (
				<button type="button" className="btn small" style={{margin: '8px 12px 12px'}} onClick={() => (haptic(6), setCreating(true))}>
					<Icon name="plus" size={15} /> New container
				</button>
			)}
		</>
	)
}

/** An LXC container's page in a sheet: like a virtual machine's (header, its screen, then its sections). */
export function ContainerSheet({c, all, onClose, onOpen}: {c: Container; all: Container[]; onClose: () => void; onOpen: (name: string) => void}) {
	return (
		<Sheet open onClose={onClose} label={c.name} tall>
			<ContainerDetail c={c} all={all} onBack={onClose} onOpen={onOpen} />
		</Sheet>
	)
}
