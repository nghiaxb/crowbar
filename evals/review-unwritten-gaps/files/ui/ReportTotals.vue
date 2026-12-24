<script setup>
defineProps({ report: Object });
</script>

<template>
  <p class="total">{{ report.total.toLocaleString() }}</p>
</template>
