<script setup>
import { ref, computed } from "vue";
import ReadOnlyBanner from "./ReadOnlyBanner.vue";
import DailyTable from "./DailyTable.vue";
import SalesTable from "./SalesTable.vue";
import CompareTable from "./CompareTable.vue";

const props = defineProps({ ownShopId: Number, selectedShop: Object });
const tab = ref("daily");
const isOtherShop = computed(() => props.selectedShop && props.selectedShop.id !== props.ownShopId);
</script>

<template>
  <nav>
    <button @click="tab = 'daily'">日計表</button>
    <button @click="tab = 'sales'">売上明細</button>
    <button @click="tab = 'compare'">店舗別比較</button>
  </nav>
  <section v-if="tab === 'daily'">
    <ReadOnlyBanner v-if="isOtherShop" :name="selectedShop.name" />
    <DailyTable :shop="selectedShop" />
  </section>
  <section v-else-if="tab === 'sales'"><SalesTable :shop="selectedShop" /></section>
  <section v-else><CompareTable /></section>
</template>
