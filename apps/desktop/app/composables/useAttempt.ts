/** Runs something that can fail: `busy` names what is running, a failure becomes a message in the corner. */
export function useAttempt() {
  const toast = useToast()
  const busy = ref('')

  async function attempt(name: string, action: () => Promise<unknown>, done?: string): Promise<boolean> {
    if (busy.value) return false
    busy.value = name
    try {
      await action()
      if (done) toast.add({ title: done, color: 'success', icon: 'i-lucide-circle-check' })
      return true
    } catch (err) {
      toast.add({ title: 'Das hat nicht geklappt', description: errorText(err), color: 'error', icon: 'i-lucide-circle-alert', duration: 15_000 })
      return false
    } finally {
      busy.value = ''
    }
  }

  return { busy: readonly(busy), attempt }
}
