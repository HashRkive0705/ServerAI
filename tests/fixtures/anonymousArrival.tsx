import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import AnonymousArrival, { type AnonymousVisit } from '../../src/components/AnonymousArrival'
const first='00000000-0000-0000-0000-000000000001'
function Fixture() {
  const [venue,setVenue]=useState(first)
  const [ready,setReady]=useState<AnonymousVisit|null>(null)
  return <>
    <button onClick={()=>{setVenue(value=>value===first?'00000000-0000-0000-0000-000000000002':first);setReady(null)}}>Switch synthetic venue</button>
    <AnonymousArrival key={venue} restaurantId={venue} actorId="synthetic-manager"
      tables={[{id:'arrival-table',tableReference:'Garden',capacity:4,status:'Vacant'}]}
      onReady={setReady} />
    {ready && <output aria-label="Recorded arrival">{ready.id}:{ready.table_id}</output>}
  </>
}
createRoot(document.getElementById('root')!).render(<Fixture />)
