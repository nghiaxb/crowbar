<script setup>
defineProps({ report: Object });
</script>

<template>
  <section :class="{ 'text-danger': !report.reconciled }">Reconciliation: {{ report.reconciled ? "matches" : "does not match" }}</section>
</template>
