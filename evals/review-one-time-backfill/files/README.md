# Bike inventory

One database serves about 40 shops. Staff sell bikes through invoices; when a customer
backs out, staff cancel the invoice and the bike goes back on sale (several times a week per shop).

A nightly cron runs `node src/jobs/markDelivered.js`, which marks bikes delivered once their
delivery date has passed. Delivered bikes leave the stock list.

`data/dev-seed.json` is the dev database snapshot. Tests: `npm test`.
