'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ResourceScreen } from '@/components/ResourceScreen';
import { btnPrimary, cardCls, EmptyState } from '@/components/ui';
import { RESOURCES } from '@/lib/resources';

export default function ResourcePage() {
  const params = useParams<{ resource: string }>();
  const config = RESOURCES[params.resource];
  if (!config) {
    return (
      <div className={cardCls}>
        <EmptyState message={`“${params.resource}” is not a known module.`} />
        <div className="pb-8 text-center">
          <Link href="/" className={btnPrimary}>Back to Dashboard</Link>
        </div>
      </div>
    );
  }
  return <ResourceScreen key={config.resource} config={config} />;
}
