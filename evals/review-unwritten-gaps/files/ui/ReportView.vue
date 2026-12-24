<script setup>
import { ref } from "vue";
import ReportTotals from "./ReportTotals.vue";
import ReportChecks from "./ReportChecks.vue";

const props = defineProps({ report: Object });
const basis = ref("paid");
</script>

<template>
  <div class="toggle">
    <button :class="{ on: basis === 'paid' }" @click="basis = 'paid'">By payment day</button>
    <button :class="{ on: basis === 'sales' }" @click="basis = 'sales'">By sale day</button>
  </div>
  <ReportTotals :report="report" />
  <ReportChecks v-if="basis === 'paid'" :report="report" />
</template>
