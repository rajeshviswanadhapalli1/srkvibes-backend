function pageParams(query = {}, { defaultLimit = 24, maxLimit = 1000 } = {}) {
  const skip = Math.max(0, Number.parseInt(query.skip, 10) || 0);
  const requested = Number.parseInt(query.limit, 10);
  const limit = Math.min(maxLimit, Math.max(1, Number.isFinite(requested) ? requested : defaultLimit));
  return { skip, limit };
}

function pageResult(items, total, skip, limit) {
  const list = items || [];
  const count = Number(total) || 0;
  return {
    items: list,
    total: count,
    skip,
    limit,
    hasMore: skip + list.length < count,
  };
}

function escapeRegex(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

module.exports = { pageParams, pageResult, escapeRegex };
