<script setup>
import { computed, reactive, ref, watch } from "vue";
import { api, toast } from "./app.js";

const props = defineProps({ gym: Object, members: Array, staff: Array });
const form = reactive({ title: "", text: "", author_id: null, scope: "all", gym_ids: [], tags: [] });
const saving = ref(false);
const authors = computed(() => props.staff.filter((s) => s.gym_id === props.gym.id));
const allowed = computed(() => (form.scope === "all" ? props.members.map((m) => m.id) : form.gym_ids));
const taggable = computed(() => props.staff.filter((s) => allowed.value.includes(s.gym_id)));

watch(() => [form.scope, form.gym_ids], () => { form.tags = []; });

async function post() {
  if (saving.value) return;
  if (!form.title || !form.text || !form.author_id) return toast.error("Failed to save the data.");
  saving.value = true;
  try {
    await api.post("/notices", form);
  } catch {
    toast.error("Failed to save the data.");
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <form @submit.prevent="post">
    <p>Posting as <b>{{ gym.name }}</b>. The time is set when you post.</p>
    <label>Title <span class="req">*</span></label><input v-model="form.title" maxlength="50">
    <label>Text <span class="req">*</span></label><textarea v-model="form.text" maxlength="2000"></textarea>
    <label>Author <span class="req">*</span></label>
    <select v-model="form.author_id"><option v-for="s in authors" :key="s.id" :value="s.id">{{ s.name }}</option></select>
    <label>Visible to</label>
    <label><input v-model="form.scope" type="radio" value="all"> All gyms</label>
    <label><input v-model="form.scope" type="radio" value="gyms"> Choose gyms</label>
    <select v-if="form.scope === 'gyms'" v-model="form.gym_ids" multiple><option v-for="m in members" :key="m.id" :value="m.id">{{ m.name }}</option></select>
    <label>Tag staff</label>
    <select v-model="form.tags" multiple><option v-for="s in taggable" :key="s.id" :value="s.id">{{ s.name }}</option></select>
    <button :disabled="saving">Post</button>
  </form>
</template>
