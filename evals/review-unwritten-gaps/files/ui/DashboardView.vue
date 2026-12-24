<script setup>
import { dashboardMonth } from "../src/period.js";

const emit = defineEmits(["period"]);
emit("period", dashboardMonth(new Date()));
</script>

<template>
  <h2>Dashboard: this month</h2>
  <slot />
</template>
