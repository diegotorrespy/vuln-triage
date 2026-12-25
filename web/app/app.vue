<script setup lang="ts">
// The two test users from the README. A real app would have a login form instead.
const users = [
  { name: 'Ana (Acme Retail)', email: 'ana@acme.test' },
  { name: 'Bruno (Globex Health)', email: 'bruno@globex.test' },
]

const { session, logIn } = useSession()
const loginError = ref('')

async function switchTo(email: string) {
  loginError.value = ''
  try {
    await logIn(email, 'password123')
  } catch (error) {
    loginError.value = errorMessage(error)
  }
}
</script>

<template>
  <header class="bg-slate-900 text-white">
    <div class="mx-auto flex max-w-7xl flex-wrap items-center gap-2 px-4 py-3">
      <h1 class="mr-auto text-lg font-semibold">Vuln Triage</h1>
      <span class="text-slate-400">Log in as</span>
      <button
        v-for="user in users"
        :key="user.email"
        class="cursor-pointer rounded-lg border px-3 py-1.5 font-medium"
        :class="
          session?.email === user.email
            ? 'border-indigo-600 bg-indigo-600'
            : 'border-slate-600 hover:bg-slate-700'
        "
        @click="switchTo(user.email)"
      >
        {{ user.name }}
      </button>
    </div>
  </header>

  <p v-if="loginError" class="error m-4">{{ loginError }}</p>
  <p v-if="!session" class="py-24 text-center text-slate-500">Choose a user to start.</p>

  <!-- A new key makes Vue build this again, so nothing from the previous user stays. -->
  <!-- Findings and proposals on the left, chat on the right. One column on small screens. -->
  <main
    v-else
    :key="session.email"
    class="mx-auto grid max-w-7xl grid-cols-1 items-start gap-4 p-4 lg:grid-cols-5"
  >
    <div class="space-y-4 lg:col-span-3">
      <FindingsTable />
      <ProposalsList />
    </div>
    <ChatPanel class="lg:col-span-2" />
  </main>
</template>
