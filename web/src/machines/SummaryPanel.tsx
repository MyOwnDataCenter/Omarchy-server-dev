import {useState} from 'react'

import {Icon} from '../icons'
import {machineStatus} from '../ui'
import {mib, rate, useMachineAction, useStats, when, type MachineDetails} from './api'
import {Actions, Chart, PendingBanner} from './panelKit'
import {cpuStatusText, memoryStatusText} from './statsWindow'

export function SummaryPanel({d}: {d: MachineDetails}) {
	const stats = useStats(d.id, d.state === 'running')
	const pts = stats.data?.points ?? []
	const last = stats.data?.last ?? pts.at(-1)
	const action = useMachineAction()
	const [notes, setNotes] = useState<string | null>(null)
	const host = typeof location !== 'undefined' ? location.hostname : ''
	const disk0 = d.hardware.disks.find((x) => x.device === 'disk')
	return (
		<div className="mx-panel">
			<PendingBanner d={d} />
			<div className="mx-summary">
				<div className="mx-card">
					<h4>Status</h4>
					<dl>
						<dt>Status</dt>
						<dd className={`st-${d.state}`}>{machineStatus(d.state).label}</dd>
						<dt>ID</dt>
						<dd>{d.vmid}</dd>
						<dt>CPU usage</dt>
						<dd>{cpuStatusText(d.state === 'running', last, d.hardware.sockets * d.hardware.cores)}</dd>
						<dt>Memory</dt>
						<dd>{memoryStatusText(d.state === 'running', last, d.hardware.memoryMb, mib)}</dd>
						<dt>Boot disk</dt>
						<dd>{disk0?.sizeGb ? `${disk0.sizeGb} GB${disk0.usedGb !== null ? ` (${disk0.usedGb} GB used)` : ''}` : '–'}</dd>
						<dt>Address</dt>
						<dd>{d.guestIps.length ? d.guestIps.join(', ') : `${host} (shared with the server; forward ports to reach it)`}</dd>
						{d.createdAt ? (
							<>
								<dt>Created</dt>
								<dd>{when(d.createdAt)}</dd>
							</>
						) : null}
					</dl>
				</div>
				<div className="mx-card">
					<h4>
						Notes
						{notes === null && (
							<button type="button" className="btn small ghost" onClick={() => setNotes(d.options.notes)}>
								<Icon name="pencil" size={14} /> Edit
							</button>
						)}
					</h4>
					{notes === null ? (
						<p className={d.options.notes ? 'mx-notes' : 'muted'}>{d.options.notes || 'No notes yet. Write down what this machine is for, logins, or anything else worth remembering.'}</p>
					) : (
						<>
							<textarea className="field mx-textarea" aria-label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={6} maxLength={8000} />
							<Actions
								onCancel={() => setNotes(null)}
								saving={action.isPending}
								onSave={() => action.mutate({path: 'machines.updateOptions', input: {id: d.id, notes}, done: 'Notes saved'}, {onSuccess: () => setNotes(null)})}
							/>
						</>
					)}
				</div>
			</div>
			{d.errorMessage && (
				<div className="error" role="alert">
					<Icon name="alert" size={18} />
					{d.errorMessage}
				</div>
			)}
			<div className="mx-charts">
				<Chart title="CPU usage" points={pts} series={[{key: 'cpu', label: 'CPU', color: 'var(--blue)'}]} max={100} format={(n) => `${n}%`} />
				<Chart title="Memory usage" points={pts} series={[{key: 'memMb', label: 'Used', color: 'var(--green)'}]} max={d.hardware.memoryMb} format={mib} />
				<Chart
					title="Network traffic"
					points={pts}
					series={[
						{key: 'netIn', label: 'In', color: 'var(--teal)'},
						{key: 'netOut', label: 'Out', color: 'var(--mauve, #c084fc)'},
					]}
					format={rate}
				/>
				<Chart
					title="Disk IO"
					points={pts}
					series={[
						{key: 'diskRead', label: 'Read', color: 'var(--peach, #fb923c)'},
						{key: 'diskWrite', label: 'Write', color: 'var(--red)'},
					]}
					format={rate}
				/>
			</div>
		</div>
	)
}
