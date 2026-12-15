# Release steps

1. Deploy the code.
2. Run `node scripts/backfill-delivery-date.js` once.
3. The nightly job picks up the new delivery dates from the next night.
