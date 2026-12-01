// A storage, folder-backup, or services drill opened as its own desktop window.
import {ComputerBackups} from '../../backups'
import {StoragePage} from '../../screens/Storage'
import {AgentServices} from '../../swarm/AgentServices'

export function SectionWindow({section, id, name, onClose}: {section: 'storage' | 'services' | 'backups'; id: string; name: string; onClose: () => void}) {
	if (section === 'storage') return <StoragePage target={{agentId: id, name}} />
	if (section === 'backups') return <ComputerBackups id={id} name={name} onClose={onClose} chrome="page" />
	return <AgentServices id={id} name={name} onClose={onClose} chrome="page" />
}
