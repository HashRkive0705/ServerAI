export type StaffRole = 'admin' | 'manager' | 'staff' | 'kitchen'

const operationalTabs = ['dashboard', 'orders', 'orders-new', 'new-order', 'tables', 'kitchen',
  'reservations', 'menu', 'inventory', 'guests', 'intelligence']
const roleTabs: Record<StaffRole, readonly string[]> = {
  admin: operationalTabs,
  manager: operationalTabs,
  staff: ['dashboard', 'orders', 'orders-new', 'new-order', 'tables', 'reservations', 'guests'],
  kitchen: ['kitchen']
}

export const staffRoleLabels: Record<StaffRole, string> = {
  admin: 'Administrator', manager: 'Manager', staff: 'Staff', kitchen: 'Kitchen'
}

export function staffWorkspaceRole(profile: { id: string; role: string; restaurant_id: string | null } | null,
  userId: string | undefined): StaffRole | null {
  if (!profile || profile.id !== userId || !profile.restaurant_id ||
      !Object.hasOwn(roleTabs, profile.role)) return null
  return profile.role as StaffRole
}

export function canOpenWorkspaceTab(role: StaffRole | null, tab: string): boolean {
  return role !== null && roleTabs[role].includes(tab)
}
