import type { ClientSummary } from '../../../shared/models/dietologist.data';

export function getClientTitle(client: ClientSummary): string | null {
    const fullName = `${client.firstName ?? ''} ${client.lastName ?? ''}`.trim();
    return fullName.length > 0 ? fullName : client.email;
}
