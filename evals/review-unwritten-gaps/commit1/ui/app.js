export const api = {
  async post(path, body) {
    const res = await fetch(`/api${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(String(res.status));
    return res.json();
  },
};

export const toast = { error: (text) => window.dispatchEvent(new CustomEvent("toast", { detail: text })) };
