/**
 * Something the service knows that changes by itself: loaded as soon as the service runs, and again every few seconds while
 * the window is visible. Only the first failure is shown. For the life of a component.
 */
export function useLive<T>(get: () => Promise<T>, seconds = 5) {
  const { running } = useAssistant()
  const { load } = useAttempt()
  const value = shallowRef<T | null>(null)
  let newest = 0
  const again = async () => {
    const mine = ++newest
    const got = await get()
    if (mine === newest) value.value = got
  }
  watch(running, (now) => { if (now) void load(again) }, { immediate: true })
  const timer = setInterval(() => {
    if (running.value && document.visibilityState === 'visible') again().catch(() => {})
  }, seconds * 1000)
  onBeforeUnmount(() => clearInterval(timer))
  return { value, again }
}
