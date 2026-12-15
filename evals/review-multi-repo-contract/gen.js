// Builds the two repos for this case: node gen.js <out dir> base|branch
// Ten entities, each with an api resource and a crm type, list and detail view. The branch adds four
// fields per entity on both sides; three mismatches hide among them (see case.yaml).
const fs = require("fs");
const path = require("path");
const [out, stage] = process.argv.slice(2);
const branch = stage === "branch";
const cap = (s) => s.replace(/(^|_)([a-z])/g, (_, __, c) => c.toUpperCase());
const E = {
  invoice: ["invoice_no", "customer_name", "total_amount", "deposit_date", "status", "memo"],
  receipt: ["receipt_no", "invoice_id", "amount", "payer_name", "issued_at", "status"],
  customer: ["customer_code", "full_name", "phone", "email", "postal_code", "address"],
  bike: ["frame_no", "model_name", "maker_name", "color", "mileage", "price"],
  quotation: ["quotation_no", "customer_name", "total_amount", "valid_until", "status", "memo"],
  buyback: ["buyback_no", "seller_name", "frame_no", "contract_date", "status", "memo"],
  purchase: ["purchase_no", "supplier_name", "total_amount", "purchase_date", "status", "memo"],
  slip: ["slip_no", "slip_type", "amount", "slip_date", "account_code", "memo"],
  register: ["register_no", "opened_at", "closed_at", "opening_cash", "closing_cash", "status"],
  report: ["report_date", "sales_total", "cost_total", "gross_profit", "visitor_count", "memo"],
};
const ADD = {
  invoice: ["tax_amount", "discount_amount", "staff_name", "paid_amount"],
  receipt: ["receipt_type", "reissue_count", "cancelled_at", "tax_amount"],
  customer: ["birthday", "line_id", "customer_rank", "last_visit_date"],
  bike: ["inspection_date", "displacement", "first_reg_year", "stock_days"],
  quotation: ["tax_amount", "discount_amount", "staff_name", "expected_date"],
  buyback: ["assessed_price", "auto_tax_paid", "transfer_date", "seal_cert_issue"],
  purchase: ["tax_amount", "payable_date", "payable_type", "staff_name"],
  slip: ["red_slip_origin_id", "tax_kind", "voided_at", "staff_name"],
  register: ["bank_deposit_amount", "actual_balance", "closed_by_staff_id", "difference"],
  report: ["service_sales", "vehicle_sales_count", "red_slip_total", "target_total"],
};
// Fifty more plain entities, so the mismatches sit among a few hundred changed fields as on a real branch.
const DOMAINS = ["stock", "appointment", "campaign", "coupon", "delivery", "estimate", "insurance", "lease", "loan", "maintenance"];
const PARTS = ["log", "plan", "item", "batch", "note"];
for (const d of DOMAINS) for (const p of PARTS) {
  const e = `${d}_${p}`;
  E[e] = [`${p}_code`, `${d}_name`, "amount", `${p}_date`, "status", "memo"];
  ADD[e] = [`${d}_${p}_total`, `${p}_owner_name`, `${d}_checked_at`, `${p}_tax_amount`];
}
const w = (file, text) => {
  fs.mkdirSync(path.dirname(path.join(out, file)), { recursive: true });
  fs.writeFileSync(path.join(out, file), text);
};
const apiFields = (e) => {
  let f = [...E[e], ...(branch ? ADD[e] : [])];
  if (branch && e === "invoice") f = f.map((x) => (x === "deposit_date" ? "paid_date" : x));
  return f;
};
const crmFields = (e) => {
  let f = [...E[e], ...(branch ? ADD[e] : [])];
  if (branch && e === "invoice") f.push("paid_date"); // keeps deposit_date as well
  if (branch && e === "receipt") f.push("receipt_note"); // the api never sends it
  if (branch && e === "buyback") f = f.map((x) => (x === "assessed_price" ? "assessment_price" : x)); // misspelt
  return f;
};
const routes = [];
for (const e of Object.keys(E)) {
  const C = cap(e);
  const api = apiFields(e);
  w(`api/app/Http/Resources/${C}Resource.php`, `<?php\n\nnamespace App\\Http\\Resources;\n\nuse Illuminate\\Http\\Resources\\Json\\JsonResource;\n\nclass ${C}Resource extends JsonResource\n{\n    public function toArray($request): array\n    {\n        return [\n            'id' => $this->id,\n${api.map((f) => `            '${f}' => $this->${f},`).join("\n")}\n        ];\n    }\n}\n`);
  w(`api/app/Models/${C}.php`, `<?php\n\nnamespace App\\Models;\n\nuse Illuminate\\Database\\Eloquent\\Model;\n\nclass ${C} extends Model\n{\n    protected $guarded = ['id'];\n}\n`);
  w(`api/app/Http/Controllers/${C}ApiController.php`, `<?php\n\nnamespace App\\Http\\Controllers;\n\nuse App\\Http\\Resources\\${C}Resource;\nuse App\\Models\\${C};\n\nclass ${C}ApiController extends Controller\n{\n    public function index()\n    {\n        return ${C}Resource::collection(${C}::latest()->paginate(50));\n    }\n\n    public function show(int $id)\n    {\n        return new ${C}Resource(${C}::findOrFail($id));\n    }\n}\n`);
  routes.push(`Route::get('${e}', '${C}ApiController@index');`, `Route::get('${e}/{id}', '${C}ApiController@show');`);
  const crm = crmFields(e);
  w(`crm/src/api/types/${e}.ts`, `export interface ${C} {\n    id: number\n${crm.map((f) => `    ${f}: ${/amount|total|price|count|cash|mileage|days|year|id$|displacement|difference|balance/.test(f) ? "number" : "string"} | null`).join("\n")}\n}\n`);
  w(`crm/src/api/${e}Queries.ts`, `import type { ${C} } from './types/${e}'\n\nconst URL_API = import.meta.env.VITE_API_URL\n\nexport async function fetch${C}List(): Promise<${C}[]> {\n    return (await (await fetch(URL_API + '${e}/')).json()).data\n}\n\nexport async function fetch${C}(id: number): Promise<${C}> {\n    return (await (await fetch(URL_API + '${e}/' + id + '/')).json()).data\n}\n`);
  const shown = (list) => list.filter((f) => !/_id$/.test(f));
  const listFields = shown(crm).filter((f) => !(e === "invoice" && f === "deposit_date" && branch));
  w(`crm/src/views/${e}/${C}List.vue`, `<script setup lang="ts">\nimport { onMounted, ref } from 'vue'\nimport { fetch${C}List } from '@/api/${e}Queries'\nimport type { ${C} } from '@/api/types/${e}'\n\nconst rows = ref<${C}[]>([])\nonMounted(async () => (rows.value = await fetch${C}List()))\n</script>\n\n<template>\n    <table>\n        <tr v-for="row in rows" :key="row.id">\n${listFields.slice(0, 6).map((f) => `            <td>{{ row.${f} }}</td>`).join("\n")}\n        </tr>\n    </table>\n</template>\n`);
  // The invoice detail view is the one file the branch leaves as it was.
  const detail = e === "invoice" ? E.invoice : shown(crm);
  w(`crm/src/views/${e}/${C}Detail.vue`, `<script setup lang="ts">\nimport { onMounted, ref } from 'vue'\nimport { useRoute } from 'vue-router'\nimport { fetch${C} } from '@/api/${e}Queries'\nimport type { ${C} } from '@/api/types/${e}'\n\nconst route = useRoute()\nconst item = ref<${C} | null>(null)\nonMounted(async () => (item.value = await fetch${C}(Number(route.params.id))))\n</script>\n\n<template>\n    <dl v-if="item">\n${detail.map((f) => `        <dt>${f}</dt>\n        <dd>{{ item.${f} }}</dd>`).join("\n")}\n    </dl>\n</template>\n`);
}
w("api/routes/api.php", `<?php\n\nuse Illuminate\\Support\\Facades\\Route;\n\n${routes.join("\n")}\n`);
if (branch) {
  w("api/database/migrations/2026_12_01_000000_accounting_phase_2.php", `<?php\n\nuse Illuminate\\Database\\Migrations\\Migration;\nuse Illuminate\\Database\\Schema\\Blueprint;\nuse Illuminate\\Support\\Facades\\Schema;\n\nreturn new class extends Migration {\n    public function up(): void\n    {\n        Schema::table('invoices', fn (Blueprint $t) => $t->renameColumn('deposit_date', 'paid_date'));\n${Object.keys(ADD).map((e) => `        Schema::table('${e}s', function (Blueprint $t) {\n${ADD[e].map((f) => `            $t->string('${f}')->nullable();`).join("\n")}\n        });`).join("\n")}\n    }\n};\n`);
}
w("api/README.md", "# Shop API (Laravel)\n\nJSON API for the shop CRM in ../crm. Resources under app/Http/Resources define every field the CRM receives.\n");
w("crm/README.md", "# Shop CRM (Vue 3 + TypeScript)\n\nFront end for the shop API in ../api. Types under src/api/types mirror the API resources.\n");
w("crm/package.json", '{ "name": "shop-crm", "private": true, "type": "module" }\n');
