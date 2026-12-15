const S = require("./status");

// Saving an invoice copies its delivery date onto the bike.
function saveInvoice(data, invoice) {
  data.invoices.push(invoice);
  const bike = data.bikes.find((b) => b.id === invoice.bikeId);
  bike.deliveryDate = invoice.deliveryDate;
  bike.status = S.CONTRACTED;
  return data;
}

// Cancelling puts the bike back on sale and clears its delivery date.
function cancelInvoice(data, invoiceId) {
  const inv = data.invoices.find((i) => i.id === invoiceId);
  inv.cancelled = true;
  const bike = data.bikes.find((b) => b.id === inv.bikeId);
  bike.deliveryDate = null;
  bike.status = S.ON_SALE;
  return data;
}

module.exports = { saveInvoice, cancelInvoice };
