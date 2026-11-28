'use client';
import { useDashboardUser } from '@/components/UserContext';
import KirView from '@/app/kir/view';

export default function Page() {
  const { user } = useDashboardUser();
  if (!user) return null;
  return <KirView user={user} />;
}
