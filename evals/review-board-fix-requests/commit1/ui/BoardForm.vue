<script setup>
import { ref } from "vue";
import { useRouter } from "vue-router";
import { api } from "@/api";

const props = defineProps({ staffOptions: Array, lastStaffId: Number });
const router = useRouter();
const title = ref("");
const body = ref("");
const staffId = ref(props.lastStaffId ?? null);
const error = ref("");

async function submit() {
  error.value = "";
  try {
    const { id } = await api.post("/board", { title: title.value, body: body.value, staffId: staffId.value });
    router.push(`/board/${id}`);
  } catch (e) {
    error.value = e.message;
  }
}
</script>

<template>
  <form class="board-form" @submit.prevent="submit">
    <label>タイトル</label><input v-model="title" maxlength="50" />
    <label>本文</label><textarea v-model="body" />
    <label>投稿者<span class="req">*</span></label>
    <select v-model="staffId">
      <option v-for="s in staffOptions" :key="s.id" :value="s.id">{{ s.role }} {{ s.name }}</option>
    </select>
    <p v-if="error" class="error">{{ error }}</p>
    <button type="submit">投稿する</button>
  </form>
</template>
