const posts = require("./board/posts");
const acks = require("./board/acks");
const { viewerFrom } = require("./viewer");
const db = require("./db");

async function findPost(id) {
  const [post] = await db.query("SELECT * FROM board_post WHERE id = ?", [id]);
  if (!post) throw Object.assign(new Error("not found"), { status: 404 });
  return post;
}

module.exports = (app) => {
  app.get("/board", async (req, res) => res.json(await posts.list(viewerFrom(req), { keyword: req.query.q })));
  app.post("/board", async (req, res) => res.json({ id: await posts.create(viewerFrom(req), req.body) }));
  app.put("/board/:id/resolve", async (req, res) => {
    await posts.setResolved(viewerFrom(req), await findPost(req.params.id), req.body.value);
    res.json({ ok: true });
  });
  app.put("/board/:id/hide", async (req, res) => {
    await posts.setHidden(viewerFrom(req), await findPost(req.params.id), req.body.value);
    res.json({ ok: true });
  });
  app.put("/board/:id/ack", async (req, res) => res.json(await acks.toggleAck(viewerFrom(req), Number(req.params.id))));
  app.get("/board/:id/ack", async (req, res) => res.json(await acks.summary(viewerFrom(req), Number(req.params.id))));
};
