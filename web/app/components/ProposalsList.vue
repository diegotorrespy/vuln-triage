<script setup lang="ts">
interface Proposal {
  id: number
  reason: string
  status: 'pending' | 'approved' | 'rejected'
  decidedBy: string | null
  findings: Array<{ id: number; cveId: string; hostname: string }>
}

const { session, api } = useSession()
const { data, error } = useAsyncData(`proposals-${session.value?.email}`, () =>
  api<{ data: Proposal[] }>('/proposals')
)
const decisionError = ref('')

const statusColors = {
  pending: 'bg-amber-100 text-amber-800',
  approved: 'bg-green-100 text-green-800',
  rejected: 'bg-slate-100 text-slate-700',
}

async function decide(id: number, decision: 'approve' | 'reject') {
  decisionError.value = ''
  try {
    await api(`/proposals/${id}/${decision}`, { method: 'POST' })
  } catch (problem) {
    decisionError.value = errorMessage(problem)
  }
  // Loads the proposals and the findings again: approving changes both.
  await refreshNuxtData()
}
</script>

<template>
  <section class="card">
    <h2>Proposals</h2>
    <p v-if="error" class="error mb-3">{{ errorMessage(error) }}</p>
    <p v-if="decisionError" class="error mb-3">{{ decisionError }}</p>
    <p v-if="data?.data.length === 0" class="text-slate-500">
      None yet. Ask the agent to propose a remediation.
    </p>

    <div class="divide-y divide-slate-200">
      <article v-for="proposal in data?.data" :key="proposal.id" class="space-y-2 py-4">
        <p class="flex flex-wrap items-center gap-2">
          <strong>#{{ proposal.id }}</strong>
          <span class="badge" :class="statusColors[proposal.status]">{{ proposal.status }}</span>
          <span v-if="proposal.decidedBy" class="text-slate-500">by {{ proposal.decidedBy }}</span>
        </p>
        <p class="wrap-anywhere">{{ proposal.reason }}</p>
        <ul class="list-disc pl-5 text-slate-600">
          <li v-for="finding in proposal.findings" :key="finding.id">
            {{ finding.cveId }} on {{ finding.hostname }}
          </li>
        </ul>
        <div v-if="proposal.status === 'pending'" class="flex gap-2 pt-1">
          <button class="button button-primary" @click="decide(proposal.id, 'approve')">
            Approve
          </button>
          <button class="button" @click="decide(proposal.id, 'reject')">Reject</button>
        </div>
      </article>
    </div>
  </section>
</template>
