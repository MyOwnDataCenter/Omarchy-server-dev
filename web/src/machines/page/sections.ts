// Shared section rules. The section components draw the rows. Callers pass each engine's own calls.
import type {MachineKind} from './features.ts'

export function filesEmpty(name: string): string {
	return `Start ${name} to see its files.`
}

export function snapshotFootnote(kind: MachineKind): string | null {
	if (kind === 'vm') return 'Snapshots are kept inside the machine’s disks (qcow2). UEFI settings aren’t part of a snapshot.'
	return null
}

export function autostartHint(kind: MachineKind): string | null {
	if (kind === 'vm') return 'Lower numbers start first.'
	if (kind === 'container') return 'Higher numbers start first and shut down last.'
	return null
}

export function showsSnapshots(kind: MachineKind): boolean {
	return kind === 'vm' || kind === 'container'
}

export function showsDelete(kind: MachineKind): boolean {
	return kind === 'vm' || kind === 'container'
}

export function showsTags(kind: MachineKind): boolean {
	return kind === 'container'
}
