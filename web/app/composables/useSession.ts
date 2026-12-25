interface Session {
  token: string
  email: string
  organization: string
}

/** Who is logged in, and how to call the API as them. */
export function useSession() {
  // Shared by every component. It's only in memory, so reloading the page logs out.
  const session = useState<Session | null>('session', () => null)

  async function logIn(email: string, password: string) {
    session.value = await $fetch<Session>('/api/login', {
      method: 'POST',
      body: { email, password },
    })
  }

  /** Calls the API with the user's token. The API gets the organization from it. */
  function api<T>(path: string, options: { method?: 'POST'; body?: object; query?: object } = {}) {
    const headers = { Authorization: `Bearer ${session.value?.token}` }
    return $fetch<T>(`/api${path}`, { ...options, headers })
  }

  return { session, logIn, api }
}

/** The API's own explanation of an error, if it sent one. */
export function errorMessage(error: unknown): string {
  const { data, message } = error as { data?: { message?: string }; message?: string }
  return data?.message ?? message ?? 'Something went wrong'
}
