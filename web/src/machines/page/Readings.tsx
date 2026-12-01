// Places the summary readings the caller already has. It does not fetch.
import type {ReactNode} from 'react'

/** An empty slot is absent. A missing series is not drawn as a number. */
function shown(node: ReactNode): boolean {
	return node != null && node !== false && node !== ''
}

export function Readings({status, address, live, charts}: {status: ReactNode; address?: ReactNode; live?: ReactNode; charts?: ReactNode}) {
	return (
		<div className="machine-readings" style={{display: 'grid', gap: 12}}>
			{shown(status) ? <div className="machine-readings-status">{status}</div> : null}
			{shown(address) ? <div className="machine-readings-address">{address}</div> : null}
			{shown(live) ? live : null}
			{shown(charts) ? charts : null}
		</div>
	)
}
