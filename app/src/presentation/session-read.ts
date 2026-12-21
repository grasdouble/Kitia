export function createSessionRead<T>(fetch: () => Promise<T>) {
  let value: T | undefined;
  let pending: Promise<T> | undefined;

  function reload() {
    const request = fetch()
      .then((next) => {
        if (pending === request) value = next;
        return next;
      })
      .finally(() => {
        if (pending === request) pending = undefined;
      });
    pending = request;
    return request;
  }

  return {
    get current() {
      return value;
    },
    read: () => pending ?? (value === undefined ? reload() : Promise.resolve(value)),
    reload,
    invalidate() {
      pending = undefined;
      value = undefined;
    },
  };
}
