import type { AdminUser } from '../models/admin-user.models';

export function adminUserFullName(user: Pick<AdminUser, 'firstName' | 'lastName'>): string | null {
    const name = [user.firstName?.trim(), user.lastName?.trim()].filter(Boolean).join(' ');
    return name.length > 0 ? name : null;
}
