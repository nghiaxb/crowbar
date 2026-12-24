<script setup>
defineProps({ members: Array });
const emit = defineEmits(["pick"]);
</script>

<template>
  <select aria-label="Gym" @change="emit('pick', $event.target.value)">
    <option value="">Own gym</option>
    <option value="all">All gyms</option>
    <option v-for="m in members" :key="m.id" :value="m.id">{{ m.name }}</option>
  </select>
</template>
