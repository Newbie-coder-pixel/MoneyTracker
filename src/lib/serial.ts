/** Makes calls of `fn` wait for each other, in order; a failed one doesn't hold up the next. */
export function serial<Args extends unknown[], Result>(fn: (...args: Args) => Promise<Result>): (...args: Args) => Promise<Result> {
  let last: Promise<unknown> = Promise.resolve()
  return (...args) => {
    const call = last.then(() => fn(...args))
    last = call.catch(() => undefined)
    return call
  }
}
