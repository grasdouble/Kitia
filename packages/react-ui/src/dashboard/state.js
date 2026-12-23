import { useEffect, useState } from 'react';

export function useDashboardResource(action, parameters, { keepValue = false } = {}) {
  const [snapshot, setSnapshot] = useState({ action: null, parameters: null });
  useEffect(() => {
    let current = true;
    const settle = (result) => {
      if (current) setSnapshot({ action, parameters, ...result });
    };
    void Promise.resolve()
      .then(() => action(parameters))
      .then(
        (value) => settle({ value }),
        (error) => settle({ error }),
      );
    return () => {
      current = false;
    };
  }, [action, parameters]);
  if (snapshot.action !== action) return { loading: true };
  if (snapshot.parameters !== parameters) return { loading: true, value: keepValue ? snapshot.value : undefined };
  return snapshot;
}
