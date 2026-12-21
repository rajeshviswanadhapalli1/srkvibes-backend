function parts(date = new Date()) {
  const list = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const read = (type) => list.find((item) => item.type === type)?.value;
  return { year: read('year'), month: read('month'), day: read('day') };
}

function istDay(date = new Date()) {
  const value = parts(date);
  return `${value.year}-${value.month}-${value.day}`;
}

function istMonth(date = new Date()) {
  const value = parts(date);
  return `${value.year}-${value.month}`;
}

function istStamp(date = new Date()) {
  return new Date(date).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
}

function rangeFor(period, value) {
  const kind = period === 'month' ? 'month' : 'day';
  const raw = String(value || '').trim();
  if (kind === 'month') {
    const month = /^\d{4}-\d{2}$/.test(raw) ? raw : istMonth();
    const [year, monthNumber] = month.split('-').map(Number);
    return {
      period: 'month',
      value: month,
      start: new Date(Date.UTC(year, monthNumber - 1, 1, -5, -30)),
      end: new Date(Date.UTC(year, monthNumber, 1, -5, -30)),
    };
  }
  const day = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : istDay();
  const [year, monthNumber, dayNumber] = day.split('-').map(Number);
  return {
    period: 'day',
    value: day,
    start: new Date(Date.UTC(year, monthNumber - 1, dayNumber, -5, -30)),
    end: new Date(Date.UTC(year, monthNumber - 1, dayNumber + 1, -5, -30)),
  };
}

function payMethod(value, { required = false } = {}) {
  const method = String(value || '').trim().toLowerCase();
  if (method === 'upi') return 'UPI';
  if (method === 'cash') return 'Cash';
  if (!required && !method) return 'Cash';
  throw new Error('Choose UPI or Cash.');
}

module.exports = { istDay, istMonth, istStamp, rangeFor, payMethod };
