<script setup>
import { computed } from "vue";

// report: the picked gym's or the whole group's running month; goal: { amount, exists } of the same pick.
const props = defineProps({ report: Object, goal: Object });
const rate = computed(() => (props.goal.amount ? Math.round((props.report.total / props.goal.amount) * 100) : 0));
</script>

<template>
  <section>
    <h3>This month</h3>
    <p v-if="!goal.exists">No goal set</p>
    <p v-else>{{ report.total.toLocaleString() }} / {{ goal.amount.toLocaleString() }} ({{ rate }}%)</p>
  </section>
</template>
