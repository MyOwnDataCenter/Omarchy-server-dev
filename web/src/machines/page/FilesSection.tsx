// The file list stays MachineFiles. A stopped machine keeps the tab and says to start it.
import {lazy, Suspense} from 'react'

import type {FilesScope} from '../../fleet/filePlaces'
import {filesEmpty} from './sections'

const MachineFiles = lazy(() => import('../../screens/Files').then((m) => ({default: m.Files})))

export function FilesSection({name, stopped, scope, windowId}: {name: string; stopped: boolean; scope?: FilesScope; windowId: string}) {
	if (stopped || !scope) return <p className="quiet">{filesEmpty(name)}</p>
	return (
		<Suspense fallback={<div className="skeleton" style={{height: 180, borderRadius: 16}} />}>
			<MachineFiles scope={scope} windowId={windowId} />
		</Suspense>
	)
}
