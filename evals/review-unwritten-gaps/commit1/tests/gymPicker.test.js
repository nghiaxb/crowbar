import test from "node:test";
import assert from "node:assert/strict";
import { ref } from "vue";
import { useGymPicker } from "../ui/useGymPicker.js";

const members = ref([{ id: 1 }, { id: 2 }]);

test("the URL opens a gym of the group", () => assert.equal(useGymPicker({ gym: "2" }, members).gym.value, 2));
test("a gym outside the group opens the own gym", () => assert.equal(useGymPicker({ gym: "3" }, members).gym.value, null));
