/**
 * Resolves as soon as the app can be shown: after `prepare`, and after `tasks` too unless those take
 * longer than `patience` (ms). Then they go on while the app is used, and when one still fails that
 * is only logged. A failure before the app is shown rejects.
 */
export async function untilUsable(prepare: () => Promise<void>, tasks: () => Promise<void>, patience: number): Promise<void> {
  await prepare()
  const running = tasks()
  running.catch((e) => console.error('Daily tasks failed', e))
  let timer: ReturnType<typeof setTimeout> | undefined
  const enough = new Promise<void>((resolve) => (timer = setTimeout(resolve, patience)))
  await Promise.race([running, enough]).finally(() => clearTimeout(timer))
}
