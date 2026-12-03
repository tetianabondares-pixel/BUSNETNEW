export type ConfirmationLabels = {
  title: string;
  bookingNumber: string;
  route: string;
  departure: string;
  arrival: string;
  passengers: string;
  total: string;
  status: string;
  created: string;
  payment: string;
  note: string;
  print: string;
};

export type ConfirmationData = {
  bookingNumber: string;
  route: string;
  departure: string;
  arrival: string | null;
  passengerNames: string[];
  total: string;
  status: string;
  created: string;
};

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => (
  { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char] as string
));

export function printBookingConfirmation(
  data: ConfirmationData,
  labels: ConfirmationLabels,
  lang: string,
) {
  const row = (label: string, value: string) =>
    `<div class="row"><strong>${escapeHtml(label)}</strong><span>${value}</span></div>`;
  const html = `<!doctype html>
<html lang="${escapeHtml(lang)}"><head><meta charset="utf-8"><title>${escapeHtml(data.bookingNumber)}</title>
<style>body{font-family:Arial,sans-serif;max-width:720px;margin:32px auto;padding:24px;color:#172033}article{border:2px solid #087DFF;border-radius:16px;padding:24px}h1{color:#087DFF;margin:0}.row{display:flex;justify-content:space-between;gap:16px;border-bottom:1px solid #ddd;padding:10px 0}.note{background:#f1f5f9;padding:10px;border-radius:8px;font-size:14px;line-height:1.5}button{margin-top:16px;padding:10px 16px}@media print{button{display:none}}</style></head>
<body><article><h1>BUSNET</h1><h2>${escapeHtml(labels.title)}</h2>
${row(labels.bookingNumber, escapeHtml(data.bookingNumber))}
${row(labels.route, escapeHtml(data.route))}
${row(labels.departure, escapeHtml(data.departure))}
${data.arrival ? row(labels.arrival, escapeHtml(data.arrival)) : ""}
${data.passengerNames.length ? row(labels.passengers, data.passengerNames.map(escapeHtml).join("<br>")) : ""}
${row(labels.total, escapeHtml(data.total))}
${row(labels.status, escapeHtml(data.status))}
${row(labels.created, escapeHtml(data.created))}
<p class="note">${escapeHtml(labels.payment)}</p>
<p class="note">${escapeHtml(labels.note)}</p></article>
<button onclick="window.print()">${escapeHtml(labels.print)}</button></body></html>`;
  const win = window.open("", "_blank");
  if (!win) return false;
  win.document.open();
  win.document.write(html);
  win.document.close();
  win.focus();
  win.onload = () => win.print();
  return true;
}
