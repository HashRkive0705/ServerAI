import assert from 'node:assert/strict'
import test from 'node:test'
import { canOpenWorkspaceTab, staffWorkspaceRole } from '../src/lib/workspaceAccess'

const profile = { id: 'signed-in-user', restaurant_id: 'venue-a' }

test('workspace admission rejects stale profiles, customer accounts and missing assignments', () => {
  assert.equal(staffWorkspaceRole({ ...profile, role: 'manager' }, 'other-user'), null)
  assert.equal(staffWorkspaceRole({ ...profile, role: 'customer' }, profile.id), null)
  assert.equal(staffWorkspaceRole({ ...profile, role: 'manager', restaurant_id: null }, profile.id), null)
  assert.equal(staffWorkspaceRole({ ...profile, role: 'constructor' }, profile.id), null)
  assert.equal(staffWorkspaceRole({ ...profile, role: 'manager' }, profile.id), 'manager')
})

test('kitchen navigation is limited to the kitchen workspace', () => {
  assert.equal(canOpenWorkspaceTab('kitchen', 'kitchen'), true)
  for (const tab of ['dashboard', 'orders', 'orders-new', 'inventory', 'intelligence', 'unrecognized']) {
    assert.equal(canOpenWorkspaceTab('kitchen', tab), false)
  }
  assert.equal(canOpenWorkspaceTab('staff', 'orders-new'), true)
  assert.equal(canOpenWorkspaceTab(null, 'kitchen'), false)
})
