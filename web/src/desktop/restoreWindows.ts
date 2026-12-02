// Windows are saved in this browser and read back on the next visit. Whatever is stored there can be
// out of date or damaged (a newer build's window kind, a half-written value, another tool's edit),
// and a window the desktop cannot draw would crash it again on every load. Keep only windows that
// can be drawn. Terminals, machine screens and Linux app windows are never restored.
const RESTORABLE_KINDS = new Set(['home', 'files', 'apps', 'store', 'machines', 'machine', 'system', 'settings', 'personalize', 'assistant', 'clips', 'app', 'section'])

const finite = (v: unknown) => typeof v === 'number' && Number.isFinite(v)

export function restoreWindows<T extends {id: string; kind: string}>(saved: unknown): T[] {
	if (!Array.isArray(saved)) return []
	return saved.filter((w): w is T => {
		if (!w || typeof w !== 'object') return false
		const x = w as Record<string, unknown>
		if (typeof x.id !== 'string' || typeof x.key !== 'string' || typeof x.kind !== 'string' || !RESTORABLE_KINDS.has(x.kind)) return false
		if (!finite(x.x) || !finite(x.y) || !finite(x.w) || !finite(x.h) || !finite(x.z)) return false
		if (x.payload !== undefined && (typeof x.payload !== 'object' || x.payload === null)) return false
		if (x.kind === 'machine') {
			const payload = x.payload as Record<string, unknown> | undefined
			const machine = payload?.machine
			if (!machine || typeof machine !== 'object') return false
			const member = machine as {kind?: unknown; id?: unknown}
			if (member.kind !== 'server' && member.kind !== 'computer' && member.kind !== 'guest' && member.kind !== 'container') return false
			if (typeof member.id !== 'string' || !member.id) return false
		}
		if (x.kind === 'section') {
			const payload = x.payload as Record<string, unknown> | undefined
			if (!payload || typeof payload.section !== 'string' || !payload.section) return false
			const agent = payload.agent
			const agentId = agent && typeof agent === 'object' ? (agent as {id?: unknown}).id : undefined
			if (payload.host !== true && typeof agentId !== 'string') return false
		}
		return true
	})
}
