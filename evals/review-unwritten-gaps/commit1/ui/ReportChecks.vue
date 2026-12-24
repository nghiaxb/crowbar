<script setup>
defineProps({ report: Object });
</script>

<template>
  <section :class="{ 'text-danger': !report.reconciled }">
    Reconciliation: {{ report.reconciled ? "matches" : "does not match" }}
    <template v-if="report.failedGyms?.length">({{ report.failedGyms.join(", ") }})</template>
  </section>
</template>
