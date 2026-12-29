import { useEffect, useState } from 'react';

/** スマホ幅（600px 未満）。PC では従来の画面を出すための判定 */
export function useNarrowScreen(): boolean {
  const [narrow, setNarrow] = useState(() => window.matchMedia('(max-width: 599px)').matches);

  useEffect(() => {
    const query = window.matchMedia('(max-width: 599px)');
    const update = () => setNarrow(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  return narrow;
}
