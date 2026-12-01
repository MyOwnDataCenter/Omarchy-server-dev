import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query'
import {useState, type CSSProperties} from 'react'

import {mutate, query} from '../api'
import {Icon} from '../icons'
import {Row, Sheet, SheetHeader, StatusPill, useToast} from '../ui'

export type SectionChrome = 'sheet' | 'page' | 'bare'

type ServiceUnit = {name: string; scope: 'user' | 'system'; load: string; active: string; sub: string; description: string}
type ContainerItem = {id: string; name: string; image: string; state: string; status: string; engine: string}
type ServicesPayload = {systemd: ServiceUnit[]; systemFailed: ServiceUnit[]; containers: ContainerItem[]; engine: string}

export function AgentServices({id, name, onClose, chrome = 'sheet'}: {id: string; name: string; onClose: () => void; chrome?: SectionChrome}) {
	const a = {id, name}
	const [tab, setTab] = useState<'user' | 'containers' | 'failed'>('user')
	const [logTarget, setLogTarget] = useState<{kind: 'user' | 'system' | 'container'; name: string} | null>(null)
	const qc = useQueryClient()
	const toast = useToast()
	const data = useQuery({
		queryKey: ['swarm.services.list', a.id],
		queryFn: () => query<ServicesPayload>('swarm.services.list', {id: a.id}),
		refetchInterval: 8000,
	})
	const logs = useQuery({
		queryKey: ['swarm.services.logs', a.id, logTarget?.kind, logTarget?.name],
		queryFn: () => query<{logs: string}>('swarm.services.logs', {id: a.id, kind: logTarget!.kind, name: logTarget!.name, lines: 200}),
		enabled: !!logTarget,
	})
	const ctrl = useMutation({
		mutationFn: (p: {kind: 'user' | 'container'; name: string; action: 'start' | 'stop' | 'restart'}) => mutate('swarm.services.control', {id: a.id, ...p}),
		onSuccess: (_r, p) => (toast(`${p.action} sent to ${p.name}`), qc.invalidateQueries({queryKey: ['swarm.services.list', a.id]})),
		onError: (e) => toast((e as Error).message, true),
	})
	const payload = data.data
	const body = (
		<>
			{chrome !== 'bare' && <SheetHeader icon={<Icon name="server" size={30} />} title="Services & Containers" subtitle={`On ${a.name}`} onClose={onClose} />}
			<div className="chips" style={{marginBottom: 12}}>
				<button type="button" className={`chip${tab === 'user' ? ' on' : ''}`} onClick={() => setTab('user')}>
					User services ({payload?.systemd.length ?? 0})
				</button>
				<button type="button" className={`chip${tab === 'containers' ? ' on' : ''}`} onClick={() => setTab('containers')}>
					Containers ({payload?.containers.length ?? 0})
				</button>
				<button type="button" className={`chip${tab === 'failed' ? ' on' : ''}`} onClick={() => setTab('failed')}>
					Failed system ({payload?.systemFailed.length ?? 0})
				</button>
			</div>
			{data.isLoading && <p className="muted">Loading…</p>}
			{data.error && <div className="error" role="alert">{(data.error as Error).message}</div>}
			{tab === 'user' && payload && (
				<div className="glass group" style={{'--inset': '62px'} as CSSProperties}>
					{payload.systemd.length === 0 && <Row icon="server" label="No user services found" />}
					{payload.systemd.map((u) => (
						<Row
							key={u.name}
							icon="server"
							color={u.active === 'active' ? '#2fbf71' : u.active === 'failed' ? '#ef5350' : '#8e8e93'}
							label={u.name}
							sub={u.description || `${u.active} (${u.sub})`}
							trailing={
								<span style={{display: 'flex', gap: 6, alignItems: 'center'}}>
									<StatusPill kind={u.active === 'active' ? 'running' : 'stopped'} label={u.sub || u.active} />
									<button type="button" className="btn small" disabled={ctrl.isPending} onClick={() => ctrl.mutate({kind: 'user', name: u.name, action: u.active === 'active' ? 'restart' : 'start'})}>
										{u.active === 'active' ? 'Restart' : 'Start'}
									</button>
									{u.active === 'active' && (
										<button type="button" className="btn small" disabled={ctrl.isPending} onClick={() => ctrl.mutate({kind: 'user', name: u.name, action: 'stop'})}>
											Stop
										</button>
									)}
									<button type="button" className="btn small" onClick={() => setLogTarget({kind: 'user', name: u.name})}>
										Logs
									</button>
								</span>
							}
						/>
					))}
				</div>
			)}
			{tab === 'containers' && payload && (
				<div className="glass group" style={{'--inset': '62px'} as CSSProperties}>
					{payload.containers.length === 0 && <Row icon="server" label={payload.engine ? `No ${payload.engine} containers found` : 'No container runtime installed'} />}
					{payload.containers.map((c) => (
						<Row
							key={c.id || c.name}
							icon="server"
							color={c.state === 'running' ? '#2fbf71' : '#8e8e93'}
							label={c.name}
							sub={`${c.image}${c.status ? ` · ${c.status}` : ''}`}
							trailing={
								<span style={{display: 'flex', gap: 6, alignItems: 'center'}}>
									<StatusPill kind={c.state === 'running' ? 'running' : 'stopped'} label={c.state === 'running' ? 'Running' : 'Stopped'} />
									<button type="button" className="btn small" disabled={ctrl.isPending} onClick={() => ctrl.mutate({kind: 'container', name: c.name, action: c.state === 'running' ? 'restart' : 'start'})}>
										{c.state === 'running' ? 'Restart' : 'Start'}
									</button>
									{c.state === 'running' && (
										<button type="button" className="btn small" disabled={ctrl.isPending} onClick={() => ctrl.mutate({kind: 'container', name: c.name, action: 'stop'})}>
											Stop
										</button>
									)}
									<button type="button" className="btn small" onClick={() => setLogTarget({kind: 'container', name: c.name})}>
										Logs
									</button>
								</span>
							}
						/>
					))}
				</div>
			)}
			{tab === 'failed' && payload && (
				<div className="glass group" style={{'--inset': '62px'} as CSSProperties}>
					{payload.systemFailed.length === 0 && <Row icon="check" color="#2fbf71" label="No failed system services" />}
					{payload.systemFailed.map((u) => (
						<Row
							key={u.name}
							icon="alert"
							color="#ef5350"
							label={u.name}
							sub={u.description || `${u.active} (${u.sub}) · read-only`}
							trailing={
								<button type="button" className="btn small" onClick={() => setLogTarget({kind: 'system', name: u.name})}>
									Logs
								</button>
							}
						/>
					))}
				</div>
			)}
			{logTarget && (
				<div className="glass" style={{marginTop: 14, padding: 12}}>
					<div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8}}>
						<b>Logs: {logTarget.name}</b>
						<button type="button" className="btn small" onClick={() => setLogTarget(null)}>
							Close
						</button>
					</div>
					<pre className="mono" style={{maxHeight: 260, overflow: 'auto', fontSize: 12, whiteSpace: 'pre-wrap', margin: 0}}>
						{logs.isLoading ? 'Loading logs…' : logs.error ? (logs.error as Error).message : (logs.data?.logs ?? 'No log lines.')}
					</pre>
				</div>
			)}
		</>
	)
	if (chrome !== 'sheet') return body
	return (
		<Sheet open onClose={onClose} label={`Services on ${a.name}`} tall>
			{body}
		</Sheet>
	)
}
