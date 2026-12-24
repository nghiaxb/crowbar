import { computed, ref } from "vue";

/** The gym named in the URL (?gym=all|{id}); null is the gym that is logged in. */
export function useGymPicker(query, members) {
  const picked = ref(query.gym === "all" ? "all" : Number(query.gym) || null);
  const gym = computed(() => {
    if (picked.value === "all") return "all";
    return members.value.some((m) => m.id === picked.value) ? picked.value : null;
  });
  return { picked, gym, isAll: computed(() => gym.value === "all") };
}
