<script setup>
defineProps({ name: String });
</script>

<template>
  <div class="banner banner--info">{{ name }}の数字を表示中（閲覧のみ）</div>
</template>
