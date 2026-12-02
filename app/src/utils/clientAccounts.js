import { apiRequest, collectionItems, nextCursor } from '../api.js';

export async function loadClientAccounts() {
  const accounts = [];
  let cursor = null;
  do {
    const query = new URLSearchParams({ limit: '100' });
    if (cursor) query.set('cursor', cursor);
    const page = await apiRequest(`/accounts?${query}`);
    accounts.push(...collectionItems(page));
    cursor = nextCursor(page);
  } while (cursor);
  return accounts;
}
