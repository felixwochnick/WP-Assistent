/**
 * Runs something that can fail; a failure becomes a message in the corner.
 * attempt: what the person clicked. One after the other, `busy` names the running one. A second click on the same is ignored.
 * load: what a page needs to show. Never holds up a click.
 */
export function useAttempt() {
  const toast = useToast()
  const busy = ref('')
  const asked = new Set<string>()
  let last: Promise<unknown> = Promise.resolve()

  const failed = (err: unknown) => void toast.add({ title: 'Das hat nicht geklappt', description: errorText(err), color: 'error', icon: 'i-lucide-circle-alert', duration: 15_000 })
  const load = (action: () => Promise<unknown>) => action().catch(failed)

  function attempt(name: string, action: () => Promise<unknown>, done?: string): Promise<boolean> {
    if (asked.has(name)) return Promise.resolve(false)
    asked.add(name)
    const mine = last.then(async () => {
      busy.value = name
      try {
        await action()
        if (done) toast.add({ title: done, color: 'success', icon: 'i-lucide-circle-check' })
        return true
      } catch (err) {
        failed(err)
        return false
      } finally {
        asked.delete(name)
        busy.value = ''
      }
    })
    last = mine
    return mine
  }

  return { busy: readonly(busy), attempt, load }
}
