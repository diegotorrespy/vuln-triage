<script setup lang="ts">
interface Finding {
  id: number
  cveId: string
  hostname: string
  status: string
  inKev: boolean
  kevDueOn: string | null
  epssScore: number | null
}

const perPage = 10
const { session, api } = useSession()

const kev = ref(false)
const minEpss = ref(0)
const page = ref(1)

// Asks the API again whenever a filter or the page changes.
const { data, error } = useAsyncData(
  `findings-${session.value?.email}`,
  () =>
    api<{ data: Finding[]; total: number }>('/findings', {
      // An undefined filter isn't sent.
      query: {
        kev: kev.value || undefined,
        minEpss: minEpss.value || undefined,
        page: page.value,
        perPage,
      },
    }),
  { watch: [kev, minEpss, page] }
)

// Other filters have other results, so start from the first page.
watch([kev, minEpss], () => {
  page.value = 1
})

const statusColors: Record<string, string> = {
  open: 'bg-amber-100 text-amber-800',
  remediation_scheduled: 'bg-blue-100 text-blue-800',
  resolved: 'bg-green-100 text-green-800',
}

const lastPage = computed(() => Math.max(1, Math.ceil((data.value?.total ?? 0) / perPage)))
</script>

<template>
  <section class="card">
    <h2>Findings</h2>

    <div class="mb-4 flex flex-wrap items-center gap-x-6 gap-y-2">
      <label class="flex items-center gap-2">
        <input v-model="kev" type="checkbox" class="size-4 accent-indigo-600" /> KEV only
      </label>
      <label class="flex items-center gap-2">
        EPSS at least
        <!-- lazy: waits until the slider is released -->
        <input
          v-model.lazy.number="minEpss"
          type="range"
          min="0"
          max="1"
          step="0.05"
          class="accent-indigo-600"
        />
        <span class="tabular-nums">{{ minEpss.toFixed(2) }}</span>
      </label>
    </div>

    <p v-if="error" class="error mb-3">{{ errorMessage(error) }}</p>

    <div class="overflow-x-auto">
      <table class="w-full text-left whitespace-nowrap">
        <thead class="border-b border-slate-200 text-xs text-slate-500">
          <tr>
            <th class="py-2 pr-4 font-medium">CVE</th>
            <th class="py-2 pr-4 font-medium">Asset</th>
            <th class="py-2 pr-4 font-medium">EPSS</th>
            <th class="py-2 pr-4 font-medium">KEV</th>
            <th class="py-2 font-medium">Status</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-100">
          <tr v-for="finding in data?.data" :key="finding.id" class="hover:bg-slate-50">
            <td class="py-2.5 pr-4 font-medium">{{ finding.cveId }}</td>
            <td class="py-2.5 pr-4">{{ finding.hostname }}</td>
            <td class="py-2.5 pr-4 tabular-nums">{{ finding.epssScore?.toFixed(3) ?? '–' }}</td>
            <td class="py-2.5 pr-4">
              <span v-if="finding.inKev" class="badge bg-red-100 text-red-800">
                KEV, due {{ finding.kevDueOn }}
              </span>
            </td>
            <td class="py-2.5">
              <span class="badge" :class="statusColors[finding.status]">
                {{ finding.status.replace('_', ' ') }}
              </span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-if="data?.total === 0" class="py-6 text-center text-slate-500">
      No findings match these filters.
    </p>

    <div class="mt-4 flex flex-wrap items-center gap-3">
      <button class="button" :disabled="page <= 1" @click="page--">Previous</button>
      <span class="text-slate-500">
        Page {{ page }} of {{ lastPage }} ({{ data?.total ?? 0 }} findings)
      </span>
      <button class="button" :disabled="page >= lastPage" @click="page++">Next</button>
    </div>
  </section>
</template>
