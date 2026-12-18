import { useEffect, useState } from 'react'

/** 与原型一致：实际窗口小于 600px 时使用折叠态。 */
export function useNarrowScreen() {
  const [narrow, setNarrow] = useState(() => window.innerWidth < 600)
  useEffect(() => {
    const onResize = () => setNarrow(window.innerWidth < 600)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  return narrow
}
