import {useMemo, useState} from 'react'

import {Icon} from '../icons'
import {useMachineAction, type MachineDetails} from './api'
import {Actions} from './panelKit'

const bootName = (d: MachineDetails, id: string) => {
	if (id === 'net') return 'Network (PXE)'
	const x = d.hardware.disks.find((y) => y.id === id)
	return x ? `${x.target}${x.device === 'cdrom' ? ' (CD/DVD)' : ''}` : id
}
export function BootOrder({d, onDone}: {d: MachineDetails; onDone: () => void}) {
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
