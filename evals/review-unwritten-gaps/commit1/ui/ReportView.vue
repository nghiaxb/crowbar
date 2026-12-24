<script setup>
import { ref } from "vue";
import ReportTotals from "./ReportTotals.vue";
import ReportChecks from "./ReportChecks.vue";
import GymPicker from "./GymPicker.vue";
import { reportMonth } from "../src/period.js";

const props = defineProps({ report: Object, members: Array });
const emit = defineEmits(["pick", "period"]);
const basis = ref("paid");
</script>

<template>
  <GymPicker :members="members" @pick="emit('pick', $event)" />
  <button @click="emit('period', reportMonth(new Date()))">This month</button>
  <div class="toggle">
    <button :class="{ on: basis === 'paid' }" @click="basis = 'paid'">By payment day</button>
    <button :class="{ on: basis === 'sales' }" @click="basis = 'sales'">By sale day</button>
  </div>
  <ReportTotals :report="report" />
  <ReportChecks v-if="basis === 'paid'" :report="report" />
</template>
