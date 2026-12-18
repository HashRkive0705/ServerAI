import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import VoucherDesk from '../../src/components/VoucherDesk'

const first = '00000000-0000-0000-0000-000000000001'
const second = '00000000-0000-0000-0000-000000000002'
function Fixture() {
  const [venue, setVenue] = useState(first)
  return <>
    <button onClick={() => setVenue(value => value === first ? second : first)}>Switch synthetic venue</button>
    <VoucherDesk key={venue} restaurantId={venue} />
  </>
}
createRoot(document.getElementById('root')!).render(<Fixture />)
