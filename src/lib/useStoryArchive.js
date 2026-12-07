import { useCallback, useEffect, useMemo, useState } from 'react'
import { storiesRepo } from './storiesRepo'
import { momentsParJour } from './storiesLogic'

// Moments archivés entre deux jours locaux (AAAA-MM-JJ inclus), pour le
// calendrier : { parJour: { 'AAAA-MM-JJ': [moments triés] } }.
export function useStoryArchive(debut, fin, { actif = true, coupleId, repo = storiesRepo } = {}) {
  const [moments, setMoments] = useState([])
  const [charge, setCharge] = useState(false)

  const recharger = useCallback(async () => {
    try { setMoments(await repo.listerArchive(debut, fin)) } catch { /* pas critique, on retentera */ }
    setCharge(true)
  }, [repo, debut, fin])

  useEffect(() => {
    if (!actif) return
    recharger()
    return coupleId ? repo.ecouter(coupleId, recharger) : undefined
  }, [actif, coupleId, repo, recharger])

  const parJour = useMemo(() => momentsParJour(moments), [moments])
  return { charge, moments, parJour, recharger, urlsSignees: repo.urlsSignees }
}
