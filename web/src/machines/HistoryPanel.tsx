import {TASK_LABEL, when, type MachineDetails, type Task} from './api'

export function TaskTable({tasks}: {tasks: Task[]}) {
	return (
		<div className="mx-table tasks" role="table">
			<div className="mx-tr head" role="row">
				<span role="columnheader">Start time</span>
				<span role="columnheader">End time</span>
				<span role="columnheader">Description</span>
				<span role="columnheader">By</span>
				<span role="columnheader">Status</span>
			</div>
			{tasks.length === 0 && <div className="mx-tr empty" role="row"><span role="cell">No tasks yet.</span></div>}
			{tasks.map((t) => (
				<div className={`mx-tr st-${t.status}`} role="row" key={`${t.machineId ?? ''}${t.id}`}>
					<span role="cell">{when(t.startedAt)}</span>
					<span role="cell">{t.endedAt ? when(t.endedAt) : ''}</span>
					<span role="cell">
						{TASK_LABEL[t.type] ?? t.type}
						{t.detail ? ` · ${t.detail}` : ''}
					</span>
					<span role="cell">{t.by ?? ''}</span>
					<span role="cell" className="mx-status">{t.status === 'running' ? <span className="spinner" /> : t.status === 'ok' ? 'OK' : (t.message ?? 'Error')}</span>
				</div>
			))}
		</div>
	)
}
export function HistoryPanel({d}: {d: MachineDetails}) {
	return (
		<div className="mx-panel">
			<TaskTable tasks={d.tasks} />
		</div>
	)
}
