export const kirApi = async (path: string, method = 'GET', body?: unknown) => {
  const response = await fetch(`/api/kir/${path}`, {
    method,
    ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok || json.ok === false) throw new Error(json.error || 'Permintaan gagal');
  return json.data;
};

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : 'Permintaan gagal');
