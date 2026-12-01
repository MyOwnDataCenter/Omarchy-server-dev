import {useEffect, useMemo, useState} from 'react'

import {Icon} from '../icons'
import {haptic} from '../ui'
import {useMachineAction, type MachineDetails} from './api'
import {Actions, Field, PendingBanner, Row, Rows, Toggle} from './panelKit'

export function OptionsPanel({d}: {d: MachineDetails}) {
	const action = useMachineAction()
	const [open, setOpen] = useState<string | null>(null)
	const o = d.options
	const toggle = (k: string) => (haptic(5), setOpen(open === k ? null : k))
	const set = (input: Record<string, unknown>, done: string) => action.mutate({path: 'machines.updateOptions', input: {id: d.id, ...input}, done}, {onSuccess: () => setOpen(null)})
	const [name, setName] = useState(d.name)
	const [order, setOrder] = useState(String(o.startupOrder ?? ''))
	const [delay, setDelay] = useState(String(o.startupDelay ?? 0))
	useEffect(() => {
		if (open === 'name') setName(d.name)
	}, [open, d.name])
	useEffect(() => {
		if (open === 'order') {
			setOrder(String(o.startupOrder ?? ''))
			setDelay(String(o.startupDelay ?? 0))
		}
	}, [open, o.startupOrder, o.startupDelay])
	const flag = (k: keyof MachineDetails['options'], label: string, note: string) => (
		<Toggle label={label} note={note} on={!!o[k]} disabled={action.isPending} onChange={(v) => action.mutate({path: 'machines.updateOptions', input: {id: d.id, [k]: v}, done: `${label} ${v ? 'on' : 'off'}`})} />
	)
	return (
		<div className="mx-panel">
			<PendingBanner d={d} />
			<Rows>
				<Row icon="pencil" label="Name" value={d.name} open={open === 'name'} onClick={() => toggle('name')}>
					<Field label="Name">
						<input className="field" value={name} maxLength={64} onChange={(e) => setName(e.target.value)} />
					</Field>
					<Actions onCancel={() => setOpen(null)} saving={action.isPending} disabled={!name.trim() || name === d.name} onSave={() => set({name: name.trim()}, 'Renamed')} />
				</Row>
				<Row icon="restart" label="Start/Shutdown order" value={`order=${o.startupOrder ?? 'any'}, delay=${o.startupDelay}s`} open={open === 'order'} onClick={() => toggle('order')}>
					<div className="mx-grid2">
						<Field label="Start order" hint="Lower starts first; empty for any.">
							<input className="field" inputMode="numeric" value={order} onChange={(e) => setOrder(e.target.value.replace(/\D/g, '').slice(0, 3))} />
						</Field>
						<Field label="Delay after (seconds)" hint="Before the next machine starts.">
							<input className="field" inputMode="numeric" value={delay} onChange={(e) => setDelay(e.target.value.replace(/\D/g, '').slice(0, 3))} />
						</Field>
					</div>
					<Actions onCancel={() => setOpen(null)} saving={action.isPending} onSave={() => set({startupOrder: order === '' ? null : Number(order), startupDelay: Number(delay) || 0}, 'Start order saved')} />
				</Row>
				<Row icon="list" label="Boot order" value={d.boot.map((b) => bootName(d, b)).join(', ')} open={open === 'boot'} onClick={() => toggle('boot')}>
					<BootOrder d={d} onDone={() => setOpen(null)} />
				</Row>
			</Rows>
			<div className="mx-flags">
				{flag('onBoot', 'Start at boot', 'Starts with the server, in its start order.')}
				{flag('protection', 'Protection', 'Prevents deleting this machine until it’s turned off.')}
				{flag('agent', 'QEMU Guest Agent', 'Lets the server read the machine’s IP addresses and shut it down cleanly. Install qemu-guest-agent inside it.')}
				{flag('tablet', 'Use tablet for pointer', 'The mouse follows your pointer exactly on the Desktop.')}
				{flag('acpi', 'ACPI support', 'Needed for Shut down to work. Turn off only for very old systems.')}
				{flag('kvm', 'KVM hardware virtualization', 'Much faster. Turn off only to troubleshoot.')}
				{flag('bootMenu', 'Boot menu', 'Shows the firmware’s boot menu for 3 seconds at start (press Esc or F12).')}
			</div>
			<p className="muted mx-foot">Hardware-level options apply at the machine’s next start.</p>
		</div>
	)
}
const bootName = (d: MachineDetails, id: string) => {
	if (id === 'net') return 'Network (PXE)'
	const x = d.hardware.disks.find((y) => y.id === id)
	return x ? `${x.target}${x.device === 'cdrom' ? ' (CD/DVD)' : ''}` : id
}
function BootOrder({d, onDone}: {d: MachineDetails; onDone: () => void}) {
	const action = useMachineAction()
	const all = useMemo(() => [...d.boot, ...d.hardware.disks.map((x) => x.id).filter((x) => !d.boot.includes(x)), ...(d.boot.includes('net') ? [] : ['net'])], [d])
	const [list, setList] = useState(all.map((id) => ({id, on: d.boot.includes(id)})))
	const move = (i: number, by: number) => {
		const next = [...list]
		const [x] = next.splice(i, 1)
		next.splice(Math.max(0, Math.min(next.length, i + by)), 0, x)
		setList(next)
	}
	const order = list.filter((x) => x.on).map((x) => x.id)
	return (
		<>
			<ol className="mx-boot">
				{list.map((x, i) => (
					<li key={x.id} className={x.on ? '' : 'off'}>
						<button type="button" role="checkbox" aria-checked={x.on} aria-label={bootName(d, x.id)} className="mx-check" onClick={() => setList(list.map((y) => (y.id === x.id ? {...y, on: !y.on} : y)))}>
							<Icon name={x.on ? 'checked' : 'unchecked'} size={18} />
						</button>
						<span>{bootName(d, x.id)}</span>
						<button type="button" className="btn small ghost" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>
							↑
						</button>
						<button type="button" className="btn small ghost" aria-label="Move down" disabled={i === list.length - 1} onClick={() => move(i, 1)}>
							↓
						</button>
					</li>
				))}
			</ol>
			<Actions onCancel={onDone} saving={action.isPending} disabled={!order.length} onSave={() => action.mutate({path: 'machines.setBootOrder', input: {id: d.id, order}, done: 'Boot order saved'}, {onSuccess: onDone})} />
		</>
	)
}
