import {useQuery} from '@tanstack/react-query'
import {useEffect, useState, type CSSProperties} from 'react'

import {query} from './api'
import {Icon} from './icons'
import {Field} from './ui'

export type InstallAddressInfo = {
	/** The web page's port, from the app's listing. */
	port: number | null
	/** False when the app listens on its port itself (on the server's own network). */
	portMovable: boolean
	name: {available: boolean; why: string; suggest: string}
}

/** What Install sends, and whether a problem is showing. */
export type AddressChoice = {port?: number; name?: string; blocked: boolean}

function useSettled<T>(value: T, ms = 350) {
	const [settled, setSettled] = useState(value)
	useEffect(() => {
		const t = setTimeout(() => setSettled(value), ms)
		return () => clearTimeout(t)
	}, [value, ms])
	return settled
}

const NAME_CHARS = /[^a-z0-9-]/g

// Where the app will be found: its port on this server, and a name on the home network (ha.local).
// Both are checked as you type. The server checks them again when you install.
export function InstallAddress({appId, appName, info, onChange}: {appId: string; appName: string; info: InstallAddressInfo; onChange: (choice: AddressChoice) => void}) {
	const [portText, setPortText] = useState(info.port ? String(info.port) : '')
	const [name, setName] = useState(info.name.available ? info.name.suggest : '')
	useEffect(() => {
		setPortText(info.port ? String(info.port) : '')
		setName(info.name.available ? info.name.suggest : '')
		// A new app gets its own defaults. A refetch of the same one keeps what was typed.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [appId])
	const port = /^\d{1,5}$/.test(portText) ? Number(portText) : null
	const settledPort = useSettled(port)
	const settledName = useSettled(name)
	const portCheck = useQuery({
		queryKey: ['apps.portCheck', appId, settledPort],
		queryFn: () => query<{port: number; problem: string; suggest: number | null}>('apps.portCheck', {appId, port: settledPort}),
		enabled: info.port !== null && settledPort !== null,
		retry: false,
		staleTime: 5_000,
	})
	const nameCheck = useQuery({
		queryKey: ['apps.nameCheck', appId, settledName],
		queryFn: () => query<{name: string; available: boolean; why: string; problem: string}>('apps.nameCheck', {appId, name: settledName}),
		enabled: info.name.available && settledName !== '',
		retry: false,
		staleTime: 5_000,
	})
	const portError = info.port === null ? '' : port === null ? 'Type a port from 1024 to 65535.' : settledPort === port && portCheck.data?.port === port ? portCheck.data.problem : ''
	const suggest = portError && portCheck.data?.suggest ? portCheck.data.suggest : null
	const nameError = name && settledName === name && nameCheck.data?.name === name ? nameCheck.data.problem : ''
	const checking = (info.port !== null && port !== null && (settledPort !== port || portCheck.isFetching)) || (name !== '' && (settledName !== name || nameCheck.isFetching))

	useEffect(() => {
		onChange({
			...(info.portMovable && port !== null && port !== info.port ? {port} : {}),
			...(name ? {name} : {}),
			blocked: !!portError || !!nameError,
		})
		// onChange is the parent's setter.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [port, name, portError, nameError, info.port, info.portMovable])

	const shownPort = portError ? info.port : (port ?? info.port)
	const address = name ? `${name}.local${shownPort ? `:${shownPort}` : ''}` : ''
	return (
		<div className="glass card install-address" style={{marginBottom: 16, borderRadius: 18}}>
			<div style={{display: 'flex', gap: 12, alignItems: 'center', marginBottom: 8}}>
				<span className="row-ico" style={{'--c': 'var(--accent)'} as CSSProperties}>
					<Icon name="network" size={18} />
				</span>
				<b style={{fontSize: 15}}>Where to find it</b>
			</div>
			{info.port !== null && (
				<div className="install-address-row">
					<Field
						label="Port"
						inputMode="numeric"
						className="mono"
						value={portText}
						disabled={!info.portMovable}
						onChange={(e) => setPortText(e.target.value.replace(/[^0-9]/g, '').slice(0, 5))}
						error={portError || undefined}
						hint={!info.portMovable ? `${appName} uses port ${info.port} itself, so it stays.` : portError ? undefined : port !== null && !checking && portCheck.data?.port === port ? 'Free to use.' : undefined}
					/>
					{suggest && (
						<button type="button" className="btn small" onClick={() => setPortText(String(suggest))}>
							Use {suggest}
						</button>
					)}
				</div>
			)}
			<div className="install-address-row">
				<div className="install-name">
					<Field
						label="Name on your network"
						value={name}
						placeholder={info.name.available ? info.name.suggest || 'name' : 'off'}
						spellCheck={false}
						autoCapitalize="off"
						autoCorrect="off"
						disabled={!info.name.available}
						onChange={(e) => setName(e.target.value.toLowerCase().replace(/\.local$/, '').replace(NAME_CHARS, '').slice(0, 63))}
						error={nameError || undefined}
						hint={!info.name.available ? info.name.why : nameError ? undefined : name ? `Phones and computers on this network can open ${address}` : 'No name: it’s opened by this server’s address.'}
					/>
					<span className="install-name-suffix mono" aria-hidden="true">
						.local
					</span>
				</div>
			</div>
		</div>
	)
}
