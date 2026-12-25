<script setup lang="ts">
interface Message {
  role: 'user' | 'assistant'
  content: string
  toolCalls?: Array<{ name: string; arguments: object }>
}

const { api } = useSession()
const messages = ref<Message[]>([])
const question = ref('')
const waiting = ref(false)
const chatError = ref('')

async function send() {
  const content = question.value.trim()
  if (!content || waiting.value) return

  messages.value.push({ role: 'user', content })
  question.value = ''
  chatError.value = ''
  waiting.value = true
  try {
    // The API doesn't store the conversation, so send all of it (it accepts up to 50 messages).
    const conversation = messages.value.slice(-50).map(({ role, content }) => ({ role, content }))
    const { answer, toolCalls } = await api<{ answer: string; toolCalls: Message['toolCalls'] }>(
      '/chat',
      { method: 'POST', body: { messages: conversation } }
    )
    messages.value.push({ role: 'assistant', content: answer, toolCalls })
    // The agent may have created a proposal.
    await refreshNuxtData()
  } catch (error) {
    // Put the question back, so it's easy to try again.
    messages.value.pop()
    question.value = content
    chatError.value = errorMessage(error)
  } finally {
    waiting.value = false
  }
}
</script>

<template>
  <section class="card space-y-3">
    <h2>Ask the agent</h2>
    <p v-if="messages.length === 0" class="text-slate-500">
      For example: What should we fix first?
    </p>

    <div
      v-for="(message, index) in messages"
      :key="index"
      class="rounded-xl px-4 py-3"
      :class="message.role === 'user' ? 'ml-8 bg-indigo-600 text-white' : 'bg-slate-100'"
    >
      <code
        v-for="(call, callIndex) in message.toolCalls"
        :key="callIndex"
        class="mb-2 block text-xs wrap-anywhere text-slate-600"
      >
        {{ call.name }}({{ JSON.stringify(call.arguments) }})
      </code>
      <!-- Vue shows this as text, never as HTML, so an answer can't inject anything. -->
      <p class="wrap-anywhere whitespace-pre-wrap">{{ message.content }}</p>
    </div>

    <p v-if="waiting" class="animate-pulse text-slate-500">
      Thinking… this can take up to a minute.
    </p>
    <p v-if="chatError" class="error">{{ chatError }}</p>

    <form class="flex gap-2" @submit.prevent="send">
      <input
        v-model="question"
        aria-label="Question"
        placeholder="Ask a question"
        class="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2"
      />
      <button class="button button-primary" :disabled="waiting || !question.trim()">Send</button>
    </form>
  </section>
</template>
